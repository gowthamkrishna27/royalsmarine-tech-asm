const { v4: uuidv4 } = require('uuid');
const ExcelJS = require('exceljs');
const sequelize = require('../config/database');
const { sendSuccess, sendError, sendPaginated } = require('../utils/response');
const { getPagination, buildMeta } = require('../utils/pagination');
const { log } = require('../utils/audit');
const { buildSamplingDataWorksheet } = require('../utils/samplingExport');
const { buildVisitTypeWorksheet } = require('../utils/visitTypeExport');

const VISIT_EDIT_WINDOW_SECONDS = 5 * 60; // Visits can only be updated within 5 minutes of submission

/**
 * Returns true if the visit represents or includes a completed final harvest.
 */
const hasFinalHarvest = (meetingType, harvestDetails) => {
  if (meetingType === 'final_harvest') return true;
  const finalH = harvestDetails?.final_harvest;
  if (!finalH || typeof finalH !== 'object') return false;
  return Object.values(finalH).some(
    val => val !== null && val !== undefined && String(val).trim() !== ''
  );
};

/**
 * Marks the referenced tank inactive in ponds when final harvest is completed.
 */
const markTankInactiveOnFinalHarvest = async ({ meetingType, harvestDetails, tankId, clientId, tankNumber, transaction }) => {
  if (!hasFinalHarvest(meetingType, harvestDetails)) return;
  if (tankId) {
    await sequelize.query(
      `UPDATE ponds SET status = 'inactive', updated_at = NOW() WHERE id = ? AND deleted_at IS NULL`,
      { replacements: [tankId], transaction }
    );
  } else if (clientId && tankNumber) {
    await sequelize.query(
      `UPDATE ponds SET status = 'inactive', updated_at = NOW()
       WHERE client_id = ? AND (tank_number = ? OR pond_name = ?) AND deleted_at IS NULL`,
      { replacements: [clientId, tankNumber, tankNumber], transaction }
    );
  }
};

const computeDocFromTank = async ({ tankId, clientId, tankNumber, visitDate, transaction }) => {
  if (!visitDate) return null;
  let pondRows = [];
  if (tankId) {
    [pondRows] = await sequelize.query(
      `SELECT seed_date, doc, doc_date FROM ponds WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      { replacements: [tankId], transaction }
    );
  } else if (clientId && tankNumber) {
    [pondRows] = await sequelize.query(
      `SELECT seed_date, doc, doc_date FROM ponds WHERE (client_id = ? OR farmer_id = ?) AND (tank_number = ? OR pond_name = ?) AND deleted_at IS NULL LIMIT 1`,
      { replacements: [clientId, clientId, tankNumber, tankNumber], transaction }
    );
  }
  const pond = pondRows?.[0];
  if (!pond) return null;
  const vDate = new Date(`${String(visitDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(vDate.getTime())) return null;
  if (pond.seed_date) {
    const sDate = new Date(`${String(pond.seed_date).slice(0, 10)}T00:00:00Z`);
    if (!Number.isNaN(sDate.getTime())) {
      return Math.max(0, Math.floor((vDate.getTime() - sDate.getTime()) / (1000 * 60 * 60 * 24)));
    }
  }
  if (pond.doc !== null && pond.doc !== undefined && pond.doc_date) {
    const dDate = new Date(`${String(pond.doc_date).slice(0, 10)}T00:00:00Z`);
    const baseDoc = parseInt(pond.doc, 10);
    if (!Number.isNaN(dDate.getTime()) && Number.isFinite(baseDoc)) {
      return Math.max(0, baseDoc + Math.floor((vDate.getTime() - dDate.getTime()) / (1000 * 60 * 60 * 24)));
    }
  }
  if (pond.doc !== null && pond.doc !== undefined) {
    const baseDoc = parseInt(pond.doc, 10);
    if (Number.isFinite(baseDoc)) return Math.max(0, baseDoc);
  }
  return null;
};

const normalizeHarvestDoc = async (harvestDetails, { tankId, clientId, tankNumber, visitDate, transaction }) => {
  if (!harvestDetails || typeof harvestDetails !== 'object') return harvestDetails;
  const result = { ...harvestDetails };

  if (Array.isArray(result.partial_harvests)) {
    const updatedPartials = [];
    for (const ph of result.partial_harvests) {
      if (ph && typeof ph === 'object') {
        const hasManualDoc = ph.doc !== undefined && ph.doc !== null && String(ph.doc).trim() !== '';
        if (!hasManualDoc) {
          const autoDoc = await computeDocFromTank({
            tankId,
            clientId,
            tankNumber,
            visitDate: ph.date || visitDate,
            transaction,
          });
          updatedPartials.push(autoDoc !== null ? { ...ph, doc: autoDoc } : ph);
        } else {
          updatedPartials.push(ph);
        }
      } else {
        updatedPartials.push(ph);
      }
    }
    result.partial_harvests = updatedPartials;
  }

  if (result.final_harvest && typeof result.final_harvest === 'object') {
    const hasManualDoc = result.final_harvest.doc !== undefined && result.final_harvest.doc !== null && String(result.final_harvest.doc).trim() !== '';
    if (!hasManualDoc) {
      const autoDoc = await computeDocFromTank({
        tankId,
        clientId,
        tankNumber,
        visitDate: result.final_harvest.date || visitDate,
        transaction,
      });
      if (autoDoc !== null) {
        result.final_harvest = { ...result.final_harvest, doc: autoDoc };
      }
    }
  }

  return result;
};

const computePreviousSamplingDate = async ({ tankId, clientId, tankNumber, visitDate, excludeVisitId, hasSampling, transaction }) => {
  const vDateStr = visitDate ? String(visitDate).slice(0, 10) : null;
  let prevVisitDate = null;

  if (clientId && (tankId || tankNumber)) {
    const tankCond = tankId ? 'tank_id = ?' : 'tank_number = ?';
    const tankVal = tankId || tankNumber;
    const samplingFilter = hasSampling
      ? "(meeting_type = 'sampling_data' OR (sampling_details IS NOT NULL AND sampling_details != '' AND sampling_details != 'null' AND sampling_details != '{}'))"
      : "meeting_type = 'sampling_data'";
    const conds = [
      'deleted_at IS NULL',
      'client_id = ?',
      tankCond,
      samplingFilter,
    ];
    const params = [clientId, tankVal];
    if (excludeVisitId) {
      conds.push('id != ?');
      params.push(excludeVisitId);
    }
    if (vDateStr) {
      conds.push('visit_date <= ?');
      params.push(vDateStr);
    }
    const [prevRows] = await sequelize.query(
      `SELECT visit_date FROM visits WHERE ${conds.join(' AND ')} ORDER BY visit_date DESC, id DESC LIMIT 1`,
      { replacements: params, transaction }
    );
    if (prevRows?.[0]?.visit_date) {
      prevVisitDate = String(prevRows[0].visit_date).slice(0, 10);
    }
  }

  if (prevVisitDate) return prevVisitDate;

  // First sampling for this tank: default previous sampling date to the tank's seed stocking date
  let pondRows = [];
  if (tankId) {
    [pondRows] = await sequelize.query(
      `SELECT seed_date FROM ponds WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      { replacements: [tankId], transaction }
    );
  } else if (clientId && tankNumber) {
    [pondRows] = await sequelize.query(
      `SELECT seed_date FROM ponds WHERE (client_id = ? OR farmer_id = ?) AND (tank_number = ? OR pond_name = ?) AND deleted_at IS NULL LIMIT 1`,
      { replacements: [clientId, clientId, tankNumber, tankNumber], transaction }
    );
  }
  if (pondRows?.[0]?.seed_date) {
    return String(pondRows[0].seed_date).slice(0, 10);
  }
  return null;
};

const getVisitCols = async () => {
  const [cols] = await sequelize.query(
    `SELECT COLUMN_NAME FROM information_schema.columns WHERE TABLE_NAME = 'visits' AND TABLE_SCHEMA = DATABASE()`
  );
  return new Set(cols.map(c => c.COLUMN_NAME));
};

const buildVisitWhere = (query, userId, role) => {
  let where = "v.deleted_at IS NULL AND v.salesperson_id IN (SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL)";
  const replacements = [];

  if (role === 'sales_executive') {
    where += ' AND v.salesperson_id = ?';
    replacements.push(userId);
  } else if (role === 'sales_manager') {
    where += ' AND (v.salesperson_id = ? OR v.salesperson_id IN (SELECT id FROM users WHERE manager_id = ? AND status = \'active\' AND deleted_at IS NULL))';
    replacements.push(userId, userId);
  }

  // Filter by Region
  if (query.region && String(query.region).trim()) {
    const reg = String(query.region).trim();
    where += ` AND (
      v.salesperson_id IN (
        SELECT u.id FROM users u
        LEFT JOIN users m ON u.manager_id = m.id
        WHERE (LOWER(u.region) = LOWER(?) OR LOWER(m.region) = LOWER(?)) AND u.deleted_at IS NULL AND u.status = 'active'
      )
      OR v.client_id IN (
        SELECT c.id FROM clients c
        LEFT JOIN users sp ON c.assigned_salesperson_id = sp.id
        LEFT JOIN users m ON c.assigned_manager_id = m.id
        LEFT JOIN users sp_m ON sp.manager_id = sp_m.id
        WHERE (
          LOWER(c.district) = LOWER(?)
          OR LOWER(c.city) = LOWER(?)
          OR LOWER(m.region) = LOWER(?)
          OR LOWER(sp_m.region) = LOWER(?)
          OR LOWER(sp.region) = LOWER(?)
        ) AND c.deleted_at IS NULL
      )
      OR EXISTS (
        SELECT 1 FROM ponds pr
        LEFT JOIN users pu ON pr.assigned_salesperson_id = pu.id
        LEFT JOIN users pm ON COALESCE(pr.assigned_manager_id, pu.manager_id) = pm.id
        WHERE (pr.id = v.tank_id OR ((pr.client_id = v.client_id OR pr.farmer_id = v.client_id) AND pr.tank_number = v.tank_number))
          AND pr.deleted_at IS NULL
          AND (LOWER(TRIM(COALESCE(pr.location, ''))) = LOWER(TRIM(?)) OR LOWER(COALESCE(pu.region, '')) = LOWER(?) OR LOWER(COALESCE(pm.region, '')) = LOWER(?))
      )
    )`;
    replacements.push(reg, reg, reg, reg, reg, reg, reg, reg, reg, reg);
  }

  // Filter by ASM (Sales Manager)
  const asmId = query.asm_id || query.manager_id;
  if (asmId) {
    where += ` AND (
      v.salesperson_id = ?
      OR v.salesperson_id IN (SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL AND status = 'active')
      OR v.client_id IN (
        SELECT id FROM clients
        WHERE (assigned_manager_id = ? OR assigned_salesperson_id IN (SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL AND status = 'active'))
          AND deleted_at IS NULL
      )
      OR EXISTS (
        SELECT 1 FROM ponds pa
        WHERE (pa.id = v.tank_id OR ((pa.client_id = v.client_id OR pa.farmer_id = v.client_id) AND pa.tank_number = v.tank_number))
          AND pa.deleted_at IS NULL
          AND (pa.assigned_manager_id = ? OR pa.assigned_salesperson_id IN (SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL AND status = 'active'))
      )
    )`;
    replacements.push(asmId, asmId, asmId, asmId, asmId, asmId);
  }

  // Filter by Tech (Sales Executive)
  const techId = query.tech_id || query.salesperson_id;
  if (techId) {
    where += ' AND v.salesperson_id = ?';
    replacements.push(techId);
  }

  // Filter by Farmer (Client)
  const farmerId = query.client_id || query.farmer_id;
  if (farmerId) {
    where += ' AND v.client_id = ?';
    replacements.push(farmerId);
  }

  if (query.approval_status) { where += ' AND v.approval_status = ?'; replacements.push(query.approval_status); }
  if (query.meeting_type) { where += ' AND v.meeting_type = ?'; replacements.push(query.meeting_type); }
  if (query.from_date) { where += ' AND v.visit_date >= ?'; replacements.push(query.from_date); }
  if (query.to_date) { where += ' AND v.visit_date <= ?'; replacements.push(query.to_date); }

  return { where, replacements };
};

const listVisits = async (req, res) => {
  const { page, limit, offset } = getPagination(req.query);
  const { where, replacements } = buildVisitWhere(req.query, req.user.id, req.user.role);

  try {
    const [[{ total }]] = await sequelize.query(
      `SELECT COUNT(*) as total FROM visits v WHERE ${where}`,
      { replacements }
    );

    const cols = await getVisitCols();
    const hasSampling = cols.has('sampling_details');
    const [visits] = await sequelize.query(
      `SELECT v.id, v.uuid, v.client_id, v.visit_date, v.visit_time, v.meeting_type, v.person_met,
              v.visit_outcome, v.approval_status, v.next_followup_date, v.created_at,
              TIMESTAMPDIFF(SECOND, v.created_at, NOW()) as seconds_since_creation,
              v.tank_id, v.tank_number, v.harvest_details${hasSampling ? ', v.sampling_details' : ''},
              c.company_name, c.contact_person, c.city,
              sp.full_name as salesperson_name
       FROM visits v
       LEFT JOIN clients c ON v.client_id = c.id
       LEFT JOIN users sp ON v.salesperson_id = sp.id
       WHERE ${where}
       ORDER BY v.visit_date DESC, v.visit_time DESC LIMIT ? OFFSET ?`,
      { replacements: [...replacements, limit, offset] }
    );

    const visitsWithEditInfo = visits.map(v => {
      let parsedHd = v.harvest_details;
      if (typeof parsedHd === 'string') { try { parsedHd = JSON.parse(parsedHd); } catch(e){} }
      let parsedSd = hasSampling ? v.sampling_details : null;
      if (typeof parsedSd === 'string') { try { parsedSd = JSON.parse(parsedSd); } catch(e){} }
      const secDb = Number(v.seconds_since_creation);
      const secNode = v.created_at ? Math.max(0, Math.floor((Date.now() - new Date(v.created_at).getTime()) / 1000)) : 999999;
      const elapsed = !isNaN(secDb) && secDb >= 0 ? secDb : secNode;
      const isEditable = elapsed <= VISIT_EDIT_WINDOW_SECONDS && v.approval_status !== 'approved';
      return {
        ...v,
        harvest_details: parsedHd,
        ...(hasSampling ? { sampling_details: parsedSd } : {}),
        is_editable: isEditable,
        edit_time_remaining_seconds: Math.max(0, VISIT_EDIT_WINDOW_SECONDS - elapsed),
      };
    });

    return sendPaginated(res, 'Visits fetched', visitsWithEditInfo, buildMeta(total, page, limit));
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};

const createVisit = async (req, res) => {
  if (['super_admin', 'admin', 'management', 'backend_ops'].includes(req.user.role)) {
    return sendError(res, 'Admins cannot create or log visits. Field visits can only be conducted by technical executives or ASMs.', 403);
  }
  const {
    visit_date, visit_time, client_id, latitude, longitude, gps_address,
    gps_captured_at, gps_denied_reason, person_met, designation_met,
    meeting_type, meeting_highlights, remarks, visit_outcome, next_action,
    next_followup_date, brands, categories,
    tank_id, tank_number, water_quality, feeding_details, medication_details, harvest_details, disease_details, sampling_details,
  } = req.body;

  try {
    // Check tank count for the farmer: 0-tank farmers can only log casual visits (without a tank)
    if (client_id) {
      const [pondCountRows] = await sequelize.query(
        'SELECT COUNT(*) AS cnt FROM ponds WHERE (client_id = ? OR farmer_id = ?) AND deleted_at IS NULL',
        { replacements: [client_id, client_id] }
      );
      const activePondCount = Number(pondCountRows[0]?.cnt || 0);
      if (activePondCount === 0) {
        if (meeting_type && !['conversion_purpose', 'casual'].includes(meeting_type)) {
          return sendError(res, 'Farmers with 0 tanks can only log a Conversion Purpose visit.', 400);
        }
      } else if (!tank_id && (!tank_number || String(tank_number).trim() === '')) {
        return sendError(res, 'Selecting a tank is mandatory when logging a new visit', 400);
      }
    } else if (!tank_id && (!tank_number || String(tank_number).trim() === '')) {
      return sendError(res, 'Selecting a tank is mandatory when logging a new visit', 400);
    }

    if (req.user.role === 'sales_executive') {
      const [c] = await sequelize.query(
        'SELECT id, assigned_salesperson_id, created_by FROM clients WHERE id = ? AND deleted_at IS NULL LIMIT 1',
        { replacements: [client_id] }
      );
      if (!c[0]) return sendError(res, 'Farmer not found', 404);
      const isFarmerAssigned = Number(c[0].assigned_salesperson_id) === Number(req.user.id);
      const isUnassignedCreator = !c[0].assigned_salesperson_id && Number(c[0].created_by) === Number(req.user.id);
      const [assignedPonds] = await sequelize.query(
        'SELECT id, pond_name, tank_number, assigned_salesperson_id FROM ponds WHERE (client_id = ? OR farmer_id = ?) AND deleted_at IS NULL',
        { replacements: [client_id, client_id] }
      );
      const hasAnyAssignedPond = assignedPonds.some(p => Number(p.assigned_salesperson_id) === Number(req.user.id));
      if (!isFarmerAssigned && !isUnassignedCreator && !hasAnyAssignedPond) {
        return sendError(res, 'Access denied: You can only log visits for your assigned farmers', 403);
      }
      if (tank_id || tank_number) {
        const matchedPond = assignedPonds.find(p =>
          (tank_id && Number(p.id) === Number(tank_id)) ||
          (tank_number && (String(p.tank_number || '').trim() === String(tank_number).trim() || String(p.pond_name || '').trim() === String(tank_number).trim()))
        );
        if (matchedPond && matchedPond.assigned_salesperson_id && Number(matchedPond.assigned_salesperson_id) !== Number(req.user.id)) {
          return sendError(res, 'Access denied: This tank is assigned to another Technical Executive', 403);
        }
      }
    }
    // Block logging new visits on tanks that have already completed their Final Harvest
    if (tank_id || (client_id && tank_number)) {
      let targetPondRows = [];
      if (tank_id) {
        [targetPondRows] = await sequelize.query(
          'SELECT * FROM ponds WHERE id = ? AND deleted_at IS NULL LIMIT 1',
          { replacements: [tank_id] }
        );
      } else {
        [targetPondRows] = await sequelize.query(
          'SELECT * FROM ponds WHERE (client_id = ? OR farmer_id = ?) AND (tank_number = ? OR pond_name = ?) AND deleted_at IS NULL LIMIT 1',
          { replacements: [client_id, client_id, tank_number, tank_number] }
        );
      }
      const targetPond = targetPondRows[0];
      if (targetPond?.status === 'harvested') {
        if (meeting_type && meeting_type !== 'casual') {
          return sendError(res, 'This tank has already completed its Final Harvest. Only a Casual Visit can be logged on this tank.', 400);
        }
      }
      const cycleStartedMs = targetPond?.cycle_started_at ? new Date(targetPond.cycle_started_at).getTime() : null;
      const [finalHarvestVisits] = await sequelize.query(
        `SELECT created_at, harvest_details FROM visits
         WHERE (tank_id = ? OR (client_id = ? AND tank_number = ?))
           AND deleted_at IS NULL
           AND harvest_details IS NOT NULL AND harvest_details != ''`,
        {
          replacements: [
            targetPond?.id || tank_id || 0,
            client_id,
            targetPond?.tank_number || tank_number || '',
          ],
        }
      );
      for (const fhRow of finalHarvestVisits) {
        if (cycleStartedMs && fhRow.created_at && new Date(fhRow.created_at).getTime() < cycleStartedMs) {
          continue;
        }
        let hd = fhRow.harvest_details;
        if (typeof hd === 'string') {
          try { hd = JSON.parse(hd); } catch (e) {}
        }
        if (hd && typeof hd === 'object' && hd.final_harvest && typeof hd.final_harvest === 'object') {
          const hasFinal = Object.values(hd.final_harvest).some(
            val => val !== null && val !== undefined && String(val).trim() !== ''
          );
          if (hasFinal) {
            if (meeting_type && meeting_type !== 'casual') {
              return sendError(res, 'This tank has already completed its Final Harvest. Only a Casual Visit can be logged on this tank.', 400);
            }
          }
        }
      }
    }
  } catch (err) {
    return sendError(res, err.message, 500);
  }

  const t = await sequelize.transaction();
  try {
    const cols = await getVisitCols();
    const hasDisease = cols.has('disease_details');
    const hasSampling = cols.has('sampling_details');
    const uuid = uuidv4();
    const formattedGpsCapturedAt = gps_captured_at ? new Date(gps_captured_at).toISOString().slice(0, 19).replace('T', ' ') : null;

    // Harvest details validations (separated for partial_harvest, final_harvest, and harvest_details)
    if (meeting_type === 'partial_harvest') {
      const hd = harvest_details || {};
      const rawPartials = Array.isArray(hd.partial_harvests) ? hd.partial_harvests : [];
      const partials = rawPartials.filter(p => p && (p.count || p.harvested_quantity || p.harvested_biomass || p.abw || p.doc || p.remarks));
      if (partials.length === 0) {
        return sendError(res, 'Please provide at least one partial harvest entry with Count.', 400);
      }
      for (let i = 0; i < partials.length; i++) {
        if (partials[i].count === undefined || partials[i].count === null || String(partials[i].count).trim() === '') {
          return sendError(res, `Count is mandatory for Partial Harvest #${partials[i].harvest_no || (i + 1)}`, 400);
        }
      }
    } else if (meeting_type === 'final_harvest') {
      const hd = harvest_details || {};
      const finalH = hd.final_harvest || {};
      if (finalH.count === undefined || finalH.count === null || String(finalH.count).trim() === '') {
        return sendError(res, 'Count is mandatory for Final Harvest', 400);
      }
    } else if (meeting_type === 'harvest_details') {
      const hd = harvest_details || {};
      const rawPartials = Array.isArray(hd.partial_harvests) ? hd.partial_harvests : [];
      const partials = rawPartials.filter(p => p && (p.count || p.harvested_quantity || p.harvested_biomass || p.abw || p.doc || p.remarks));
      const finalH = hd.final_harvest || {};
      const hasFinalData = Object.values(finalH).some(val => val !== null && val !== undefined && String(val).trim() !== '');

      if (partials.length === 0 && !hasFinalData) {
        return sendError(res, 'Harvest details are required. Please provide harvest details with Count.', 400);
      }

      for (let i = 0; i < partials.length; i++) {
        if (partials[i].count === undefined || partials[i].count === null || String(partials[i].count).trim() === '') {
          return sendError(res, `Count is mandatory for Partial Harvest #${partials[i].harvest_no || (i + 1)}`, 400);
        }
      }

      if (hasFinalData || partials.length === 0) {
        if (finalH.count === undefined || finalH.count === null || String(finalH.count).trim() === '') {
          return sendError(res, 'Count is mandatory for Final Harvest', 400);
        }
      }
    } else if (harvest_details) {
      const hd = harvest_details;
      const rawPartials = Array.isArray(hd.partial_harvests) ? hd.partial_harvests : [];
      const partials = rawPartials.filter(p => p && (p.count || p.harvested_quantity || p.harvested_biomass || p.abw || p.doc || p.remarks));
      const finalH = hd.final_harvest || {};
      const hasFinalData = Object.values(finalH).some(val => val !== null && val !== undefined && String(val).trim() !== '');

      for (let i = 0; i < partials.length; i++) {
        if (partials[i].count === undefined || partials[i].count === null || String(partials[i].count).trim() === '') {
          return sendError(res, `Count is mandatory for Partial Harvest #${partials[i].harvest_no || (i + 1)}`, 400);
        }
      }

      if (hasFinalData) {
        if (finalH.count === undefined || finalH.count === null || String(finalH.count).trim() === '') {
          return sendError(res, 'Count is mandatory for Final Harvest', 400);
        }
      }
    }


    const jsonWaterQuality = water_quality ? JSON.stringify(water_quality) : null;
    const jsonFeeding = feeding_details ? JSON.stringify(feeding_details) : null;
    const jsonMedication = medication_details ? JSON.stringify(medication_details) : null;
    const normalizedHarvest = harvest_details
      ? await normalizeHarvestDoc(harvest_details, {
          tankId: tank_id,
          clientId: client_id,
          tankNumber: tank_number,
          visitDate: visit_date,
          transaction: t,
        })
      : harvest_details;
    const jsonHarvest = normalizedHarvest ? JSON.stringify(normalizedHarvest) : null;
    const jsonDisease = disease_details ? JSON.stringify(disease_details) : null;
    let normalizedSampling = sampling_details;
    if (normalizedSampling && typeof normalizedSampling === 'object') {
      const hasManualSamplingDoc = normalizedSampling.doc !== undefined && normalizedSampling.doc !== null && String(normalizedSampling.doc).trim() !== '';
      const autoDoc = hasManualSamplingDoc
        ? normalizedSampling.doc
        : await computeDocFromTank({
            tankId: tank_id,
            clientId: client_id,
            tankNumber: tank_number,
            visitDate: visit_date,
            transaction: t,
          });
      const hasManualPrevDate = normalizedSampling.previous_sampling_date !== undefined && normalizedSampling.previous_sampling_date !== null && String(normalizedSampling.previous_sampling_date).trim() !== '';
      const autoPrevSamplingDate = hasManualPrevDate
        ? String(normalizedSampling.previous_sampling_date).slice(0, 10)
        : await computePreviousSamplingDate({
            tankId: tank_id,
            clientId: client_id,
            tankNumber: tank_number,
            visitDate: visit_date,
            hasSampling,
            transaction: t,
          });
      normalizedSampling = {
        ...normalizedSampling,
        doc: autoDoc !== null && autoDoc !== undefined ? autoDoc : '',
        previous_sampling_date: autoPrevSamplingDate || '',
      };
    }
    const jsonSampling = normalizedSampling ? JSON.stringify(normalizedSampling) : null;
    const effectiveRemarks = remarks || (normalizedSampling?.remarks ? String(normalizedSampling.remarks) : null);

    const fields = [
      'uuid', 'visit_date', 'visit_time', 'salesperson_id', 'client_id', 'latitude', 'longitude',
      'gps_address', 'gps_captured_at', 'gps_denied_reason', 'person_met', 'designation_met', 'meeting_type',
      'meeting_highlights', 'remarks', 'visit_outcome', 'next_action', 'next_followup_date',
      'tank_id', 'tank_number', 'water_quality', 'feeding_details', 'medication_details', 'harvest_details',
    ];
    const replacements = [
      uuid, visit_date, visit_time, req.user.id, client_id,
      latitude || null, longitude || null, gps_address || null,
      formattedGpsCapturedAt, gps_denied_reason || null,
      person_met || null, designation_met || null, meeting_type,
      meeting_highlights || null, effectiveRemarks, visit_outcome || null,
      next_action || null, next_followup_date || null,
      tank_id || null, tank_number || null, jsonWaterQuality, jsonFeeding, jsonMedication, jsonHarvest,
    ];
    if (hasDisease) {
      fields.push('disease_details');
      replacements.push(jsonDisease);
    }
    if (hasSampling) {
      fields.push('sampling_details');
      replacements.push(jsonSampling);
    }
    fields.push('created_by');
    replacements.push(req.user.id);

    const [insertResult] = await sequelize.query(
      `INSERT INTO visits (${fields.join(', ')})
       VALUES (${fields.map(() => '?').join(', ')})`,
      { replacements, transaction: t }
    );

    const visitId = typeof insertResult === 'number' ? insertResult : (insertResult?.insertId || insertResult);

    // Auto-complete any pending or overdue weekly tank test for this tank and week
    if (tank_id && (meeting_type === 'water_quality' || water_quality)) {
      try {
        const [[ywRow]] = await sequelize.query(
          'SELECT YEARWEEK(?, 1) as yw',
          { replacements: [visit_date || new Date().toISOString().slice(0, 10)], transaction: t }
        );
        if (ywRow?.yw) {
          await sequelize.query(
            `UPDATE followups 
             SET status = 'completed', completed_date = NOW(), updated_at = NOW(),
                 completed_by = ?,
                 visit_id = ?,
                 completion_notes = CONCAT('Completed via water test visit #', ?)
             WHERE tank_id = ? AND test_week = ? AND status IN ('pending', 'overdue') AND deleted_at IS NULL`,
            { replacements: [req.user.id, visitId, visitId, tank_id, String(ywRow.yw)], transaction: t }
          );
        }
      } catch (ywErr) {
        console.warn('Auto-completing weekly test followup note:', ywErr.message);
      }
    }

    // Auto-create follow-up only if admin set a due/overdue follow-up date
    if (next_followup_date && ['super_admin', 'admin'].includes(req.user.role)) {
      const followupDate = new Date(`${String(next_followup_date).slice(0, 10)}T00:00:00`);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (!Number.isNaN(followupDate.getTime()) && followupDate <= today) {
        await sequelize.query(
          `INSERT INTO followups (uuid, title, client_id, visit_id, assigned_salesperson_id, followup_date, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          {
            replacements: [uuidv4(), `Follow-up after ${meeting_type} visit`, client_id, visitId, req.user.id, next_followup_date, req.user.id],
            transaction: t,
          }
        );
      }
    }

    await markTankInactiveOnFinalHarvest({
      meetingType: meeting_type,
      harvestDetails: harvest_details,
      tankId: tank_id,
      clientId: client_id,
      tankNumber: tank_number,
      transaction: t,
    });

    await t.commit();

    await log({ action: 'VISIT_SUBMITTED', module: 'visits', recordId: visitId, performedBy: req.user.id, req });

    return sendSuccess(res, 'Visit submitted successfully', { id: visitId, uuid }, 201);
  } catch (err) {
    await t.rollback();
    return sendError(res, err.message, 500);
  }
};

const getVisit = async (req, res) => {
  try {
    const [visits] = await sequelize.query(
      `SELECT v.*, c.company_name, c.city, c.state,
              p.stocking_quantity_lakhs as pond_stocking_quantity_lakhs,
              TIMESTAMPDIFF(SECOND, v.created_at, NOW()) as seconds_since_creation,
              sp.full_name as salesperson_name, ab.full_name as approved_by_name
       FROM visits v
       LEFT JOIN clients c ON v.client_id = c.id
       LEFT JOIN ponds p ON (v.tank_id = p.id OR (v.client_id = p.client_id AND v.tank_number = p.tank_number))
       LEFT JOIN users sp ON v.salesperson_id = sp.id
       LEFT JOIN users ab ON v.approved_by = ab.id
       WHERE v.id = ? AND v.deleted_at IS NULL LIMIT 1`,
      { replacements: [req.params.id] }
    );
    if (!visits[0]) return sendError(res, 'Visit not found', 404);

    const visit = visits[0];

    // Data isolation: Sales Executive can only view their assigned farmers/tanks' visits
    if (req.user.role === 'sales_executive') {
      const isSelfVisit = Number(visit.salesperson_id) === Number(req.user.id);
      if (!isSelfVisit) {
        const [c] = await sequelize.query(
          'SELECT id, assigned_salesperson_id, created_by FROM clients WHERE id = ? AND deleted_at IS NULL LIMIT 1',
          { replacements: [visit.client_id] }
        );
        const [pRow] = await sequelize.query(
          'SELECT id FROM ponds WHERE (client_id = ? OR farmer_id = ?) AND assigned_salesperson_id = ? AND deleted_at IS NULL LIMIT 1',
          { replacements: [visit.client_id, visit.client_id, req.user.id] }
        );
        const isAssigned = (c[0] && (
          Number(c[0].assigned_salesperson_id) === Number(req.user.id) ||
          (!c[0].assigned_salesperson_id && Number(c[0].created_by) === Number(req.user.id))
        )) || Boolean(pRow[0]);
        if (!isAssigned) {
          return sendError(res, 'Access denied: not your assigned farmer', 403);
        }
      }
    }

    // Data isolation: Sales Manager can only view their own visits or their team's visits
    if (req.user.role === 'sales_manager') {
      const isSelf = visit.salesperson_id === req.user.id;
      if (!isSelf) {
        const [managed] = await sequelize.query(
          'SELECT id FROM users WHERE id = ? AND manager_id = ? LIMIT 1',
          { replacements: [visit.salesperson_id, req.user.id] }
        );
        if (!managed.length) return sendError(res, 'Access denied: visit outside your territory', 403);
      }
    }

    let attachments = [];
    try {
      const [att] = await sequelize.query(
        'SELECT id, original_name, file_type, file_size, created_at FROM visit_attachments WHERE visit_id = ?',
        { replacements: [req.params.id] }
      );
      attachments = att || [];
    } catch (e) {
      // Table might be absent or empty, don't crash
      attachments = [];
    }

    const safeParse = (val) => {
      if (!val) return null;
      let parsed = val;
      if (typeof parsed === 'string') {
        try { parsed = JSON.parse(parsed); } catch { return parsed; }
      }
      if (typeof parsed === 'string') {
        try { parsed = JSON.parse(parsed); } catch {}
      }
      return parsed;
    };
    visit.water_quality = safeParse(visit.water_quality);
    visit.feeding_details = safeParse(visit.feeding_details);
    visit.medication_details = safeParse(visit.medication_details);
    visit.harvest_details = safeParse(visit.harvest_details);
    if (visit.harvest_details && typeof visit.harvest_details === 'object') {
      visit.harvest_details = await normalizeHarvestDoc(visit.harvest_details, {
        tankId: visit.tank_id,
        clientId: visit.client_id,
        tankNumber: visit.tank_number,
        visitDate: visit.visit_date,
      });
    }
    visit.disease_details = safeParse(visit.disease_details);
    visit.sampling_details = safeParse(visit.sampling_details);

    const secDb = Number(visit.seconds_since_creation);
    const secNode = visit.created_at ? Math.max(0, Math.floor((Date.now() - new Date(visit.created_at).getTime()) / 1000)) : 999999;
    const elapsed = !isNaN(secDb) && secDb >= 0 ? secDb : secNode;
    const isEditable = elapsed <= VISIT_EDIT_WINDOW_SECONDS && visit.approval_status !== 'approved';
    const remainingSeconds = Math.max(0, VISIT_EDIT_WINDOW_SECONDS - elapsed);

    return sendSuccess(res, 'Visit fetched', {
      ...visit,
      brands: [],
      categories: [],
      attachments,
      is_editable: isEditable,
      edit_time_remaining_seconds: remainingSeconds,
    });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};

const updateVisit = async (req, res) => {
  try {
    const [visits] = await sequelize.query(
      `SELECT id, client_id, salesperson_id, approval_status, created_at,
              TIMESTAMPDIFF(SECOND, created_at, NOW()) as seconds_since_creation
       FROM visits WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      { replacements: [req.params.id] }
    );
    if (!visits[0]) return sendError(res, 'Visit not found', 404);

    const visit = visits[0];
    const isAdminUser = ['super_admin', 'admin'].includes(req.user.role);
    if (!isAdminUser) {
      return sendError(res, 'Only admins can edit visit logs.', 403);
    }
    if (req.user.role === 'sales_executive') {
      if (visit.salesperson_id !== req.user.id) return sendError(res, 'Access denied: not your visit', 403);
      const [c] = await sequelize.query(
        'SELECT id, assigned_salesperson_id, created_by FROM clients WHERE id = ? AND deleted_at IS NULL LIMIT 1',
        { replacements: [visit.client_id] }
      );
      const [pRow] = await sequelize.query(
        'SELECT id FROM ponds WHERE (client_id = ? OR farmer_id = ?) AND assigned_salesperson_id = ? AND deleted_at IS NULL LIMIT 1',
        { replacements: [visit.client_id, visit.client_id, req.user.id] }
      );
      const isAssigned = (c[0] && (
        Number(c[0].assigned_salesperson_id) === Number(req.user.id) ||
        (!c[0].assigned_salesperson_id && Number(c[0].created_by) === Number(req.user.id))
      )) || Boolean(pRow[0]);
      if (!isAssigned) {
        return sendError(res, 'Access denied: not your assigned farmer', 403);
      }
    }

    if (!isAdminUser) {
      if (visit.approval_status === 'approved') {
        return sendError(res, 'Approved visits cannot be modified', 400);
      }

      // Enforce 5-minute update limit from submission time
      const secDb = Number(visit.seconds_since_creation);
      const secNode = visit.created_at ? Math.max(0, Math.floor((Date.now() - new Date(visit.created_at).getTime()) / 1000)) : 999999;
      const elapsedSeconds = !isNaN(secDb) && secDb >= 0 ? secDb : secNode;

      if (elapsedSeconds > VISIT_EDIT_WINDOW_SECONDS) {
        return sendError(res, 'Visit update window has expired. Visits can only be edited within 5 minutes of submission.', 403);
      }
    }

  const {
    visit_date, visit_time, person_met, designation_met, meeting_type,
    meeting_highlights, remarks, visit_outcome, next_action, next_followup_date,
    brands, categories,
    tank_id, tank_number, water_quality, feeding_details, medication_details, harvest_details, disease_details, sampling_details,
  } = req.body;

    if (meeting_type === 'partial_harvest' && harvest_details !== undefined) {
      const hd = harvest_details || {};
      const rawPartials = Array.isArray(hd.partial_harvests) ? hd.partial_harvests : [];
      const partials = rawPartials.filter(p => p && (p.count || p.harvested_quantity || p.harvested_biomass || p.abw || p.doc || p.remarks));
      if (partials.length === 0) {
        return sendError(res, 'Please provide at least one partial harvest entry with Count.', 400);
      }
      for (let i = 0; i < partials.length; i++) {
        if (partials[i].count === undefined || partials[i].count === null || String(partials[i].count).trim() === '') {
          return sendError(res, `Count is mandatory for Partial Harvest #${partials[i].harvest_no || (i + 1)}`, 400);
        }
      }
    } else if (meeting_type === 'final_harvest' && harvest_details !== undefined) {
      const hd = harvest_details || {};
      const finalH = hd.final_harvest || {};
      if (finalH.count === undefined || finalH.count === null || String(finalH.count).trim() === '') {
        return sendError(res, 'Count is mandatory for Final Harvest', 400);
      }
    } else if (meeting_type === 'harvest_details' && harvest_details !== undefined) {
      const hd = harvest_details || {};
      const rawPartials = Array.isArray(hd.partial_harvests) ? hd.partial_harvests : [];
      const partials = rawPartials.filter(p => p && (p.count || p.harvested_quantity || p.harvested_biomass || p.abw || p.doc || p.remarks));
      const finalH = hd.final_harvest || {};
      const hasFinalData = Object.values(finalH).some(val => val !== null && val !== undefined && String(val).trim() !== '');
      if (partials.length === 0 && !hasFinalData) {
        return sendError(res, 'Harvest details are required. Please provide harvest details with Count.', 400);
      }
      for (let i = 0; i < partials.length; i++) {
        if (partials[i].count === undefined || partials[i].count === null || String(partials[i].count).trim() === '') {
          return sendError(res, `Count is mandatory for Partial Harvest #${partials[i].harvest_no || (i + 1)}`, 400);
        }
      }
      if (hasFinalData || partials.length === 0) {
        if (finalH.count === undefined || finalH.count === null || String(finalH.count).trim() === '') {
          return sendError(res, 'Count is mandatory for Final Harvest', 400);
        }
      }
    } else if (harvest_details) {
      const hd = harvest_details;
      const rawPartials = Array.isArray(hd.partial_harvests) ? hd.partial_harvests : [];
      const partials = rawPartials.filter(p => p && (p.count || p.harvested_quantity || p.harvested_biomass || p.abw || p.doc || p.remarks));
      const finalH = hd.final_harvest || {};
      const hasFinalData = Object.values(finalH).some(val => val !== null && val !== undefined && String(val).trim() !== '');
      for (let i = 0; i < partials.length; i++) {
        if (partials[i].count === undefined || partials[i].count === null || String(partials[i].count).trim() === '') {
          return sendError(res, `Count is mandatory for Partial Harvest #${partials[i].harvest_no || (i + 1)}`, 400);
        }
      }
      if (hasFinalData) {
        if (finalH.count === undefined || finalH.count === null || String(finalH.count).trim() === '') {
          return sendError(res, 'Count is mandatory for Final Harvest', 400);
        }
      }
    }

    const cols = await getVisitCols();
    const hasDisease = cols.has('disease_details');
    const hasSampling = cols.has('sampling_details');
    const jsonWaterQuality = water_quality !== undefined ? (water_quality ? JSON.stringify(water_quality) : null) : undefined;
    const jsonFeeding = feeding_details !== undefined ? (feeding_details ? JSON.stringify(feeding_details) : null) : undefined;
    const jsonMedication = medication_details !== undefined ? (medication_details ? JSON.stringify(medication_details) : null) : undefined;
    const normalizedHarvest = harvest_details !== undefined
      ? (harvest_details
          ? await normalizeHarvestDoc(harvest_details, {
              tankId: tank_id || visit.tank_id,
              clientId: visit.client_id,
              tankNumber: tank_number || visit.tank_number,
              visitDate: visit_date || visit.visit_date,
            })
          : null)
      : undefined;
    const jsonHarvest = normalizedHarvest !== undefined ? (normalizedHarvest ? JSON.stringify(normalizedHarvest) : null) : undefined;
    const jsonDisease = disease_details !== undefined ? (disease_details ? JSON.stringify(disease_details) : null) : undefined;
    let normalizedSampling = sampling_details;
    if (normalizedSampling && typeof normalizedSampling === 'object') {
      const hasManualSamplingDoc = normalizedSampling.doc !== undefined && normalizedSampling.doc !== null && String(normalizedSampling.doc).trim() !== '';
      const autoDoc = hasManualSamplingDoc
        ? normalizedSampling.doc
        : await computeDocFromTank({
            tankId: tank_id || visit.tank_id,
            clientId: visit.client_id,
            tankNumber: tank_number || visit.tank_number,
            visitDate: visit_date || visit.visit_date,
          });
      const hasManualPrevDate = normalizedSampling.previous_sampling_date !== undefined && normalizedSampling.previous_sampling_date !== null && String(normalizedSampling.previous_sampling_date).trim() !== '';
      const autoPrevSamplingDate = hasManualPrevDate
        ? String(normalizedSampling.previous_sampling_date).slice(0, 10)
        : await computePreviousSamplingDate({
            tankId: tank_id || visit.tank_id,
            clientId: visit.client_id,
            tankNumber: tank_number || visit.tank_number,
            visitDate: visit_date || visit.visit_date,
            excludeVisitId: req.params.id,
            hasSampling,
          });
      normalizedSampling = {
        ...normalizedSampling,
        doc: autoDoc !== null && autoDoc !== undefined ? autoDoc : '',
        previous_sampling_date: autoPrevSamplingDate || '',
      };
    }
    const jsonSampling = normalizedSampling !== undefined ? (normalizedSampling ? JSON.stringify(normalizedSampling) : null) : undefined;
    const effectiveRemarks = remarks || (normalizedSampling?.remarks ? String(normalizedSampling.remarks) : null);

    const t = await sequelize.transaction();
    try {
      const setParts = [
        'visit_date=?', 'visit_time=?', 'person_met=?', 'designation_met=?',
        'meeting_type=?', 'meeting_highlights=?', 'remarks=?', 'visit_outcome=?', 'next_action=?',
        'next_followup_date=?',
        'tank_id = COALESCE(?, tank_id)',
        'tank_number = COALESCE(?, tank_number)',
        'water_quality = CASE WHEN ? IS NOT NULL THEN ? ELSE water_quality END',
        'feeding_details = CASE WHEN ? IS NOT NULL THEN ? ELSE feeding_details END',
        'medication_details = CASE WHEN ? IS NOT NULL THEN ? ELSE medication_details END',
        'harvest_details = CASE WHEN ? IS NOT NULL THEN ? ELSE harvest_details END',
      ];
      const replacements = [
        visit_date || null,
        visit_time || null,
        person_met || null,
        designation_met || null,
        meeting_type || null,
        meeting_highlights || null,
        effectiveRemarks,
        visit_outcome || null,
        next_action || null,
        next_followup_date || null,
        tank_id || null,
        tank_number || null,
        jsonWaterQuality !== undefined ? 1 : null, jsonWaterQuality || null,
        jsonFeeding !== undefined ? 1 : null, jsonFeeding || null,
        jsonMedication !== undefined ? 1 : null, jsonMedication || null,
        jsonHarvest !== undefined ? 1 : null, jsonHarvest || null,
      ];
      if (hasDisease) {
        setParts.push('disease_details = CASE WHEN ? IS NOT NULL THEN ? ELSE disease_details END');
        replacements.push(jsonDisease !== undefined ? 1 : null, jsonDisease || null);
      }
      if (hasSampling) {
        setParts.push('sampling_details = CASE WHEN ? IS NOT NULL THEN ? ELSE sampling_details END');
        replacements.push(jsonSampling !== undefined ? 1 : null, jsonSampling || null);
      }
      setParts.push('updated_at=NOW()');
      replacements.push(req.params.id);

      await sequelize.query(
        `UPDATE visits SET ${setParts.join(', ')} WHERE id=?`,
        { replacements, transaction: t }
      );

      let effectiveHarvest = harvest_details;
      if (effectiveHarvest === undefined && visit.harvest_details) {
        try {
          effectiveHarvest = typeof visit.harvest_details === 'string'
            ? JSON.parse(visit.harvest_details)
            : visit.harvest_details;
        } catch {
          effectiveHarvest = null;
        }
      }
      await markTankInactiveOnFinalHarvest({
        meetingType: meeting_type || visit.meeting_type,
        harvestDetails: effectiveHarvest,
        tankId: tank_id || visit.tank_id,
        clientId: visit.client_id,
        tankNumber: tank_number || visit.tank_number,
        transaction: t,
      });

      await t.commit();
    } catch (updateErr) {
      await t.rollback();
      throw updateErr;
    }

    await log({ action: 'VISIT_UPDATED', module: 'visits', recordId: req.params.id, performedBy: req.user.id, req });
    return sendSuccess(res, 'Visit updated');
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};

const approveVisit = async (req, res) => {
  const { status, rejection_reason } = req.body;
  if (!['approved', 'rejected'].includes(status)) return sendError(res, 'Invalid status');
  if (status === 'rejected' && !rejection_reason) return sendError(res, 'Rejection reason required');

  try {
    await sequelize.query(
      `UPDATE visits SET approval_status=?, approved_by=?, approved_at=NOW(), rejection_reason=? WHERE id=?`,
      { replacements: [status, req.user.id, rejection_reason || null, req.params.id] }
    );
    await log({ action: `VISIT_${status.toUpperCase()}`, module: 'visits', recordId: req.params.id, performedBy: req.user.id, req });
    return sendSuccess(res, `Visit ${status} successfully`);
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};

const uploadAttachment = async (req, res) => {
  if (!req.file) return sendError(res, 'No file uploaded');
  try {
    const [visits] = await sequelize.query(
      `SELECT id, client_id, salesperson_id, approval_status, created_at,
              TIMESTAMPDIFF(SECOND, created_at, NOW()) as seconds_since_creation
       FROM visits WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      { replacements: [req.params.id] }
    );
    if (!visits[0]) return sendError(res, 'Visit not found', 404);
    const visit = visits[0];
    if (req.user.role === 'sales_executive') {
      if (visit.salesperson_id !== req.user.id) return sendError(res, 'Access denied: not your visit', 403);
      const [c] = await sequelize.query(
        'SELECT id, assigned_salesperson_id, created_by FROM clients WHERE id = ? AND deleted_at IS NULL LIMIT 1',
        { replacements: [visit.client_id] }
      );
      const [pRow] = await sequelize.query(
        'SELECT id FROM ponds WHERE (client_id = ? OR farmer_id = ?) AND assigned_salesperson_id = ? AND deleted_at IS NULL LIMIT 1',
        { replacements: [visit.client_id, visit.client_id, req.user.id] }
      );
      const isAssigned = (c[0] && (
        Number(c[0].assigned_salesperson_id) === Number(req.user.id) ||
        (!c[0].assigned_salesperson_id && Number(c[0].created_by) === Number(req.user.id))
      )) || Boolean(pRow[0]);
      if (!isAssigned) {
        return sendError(res, 'Access denied: not your assigned farmer', 403);
      }
    }
    if (visit.approval_status === 'approved') {
      return sendError(res, 'Approved visits cannot be modified', 400);
    }
    const secDb = Number(visit.seconds_since_creation);
    const secNode = visit.created_at ? Math.max(0, Math.floor((Date.now() - new Date(visit.created_at).getTime()) / 1000)) : 999999;
    const elapsedSeconds = !isNaN(secDb) && secDb >= 0 ? secDb : secNode;
    if (elapsedSeconds > VISIT_EDIT_WINDOW_SECONDS) {
      return sendError(res, 'Attachments can only be uploaded within 5 minutes of visit submission', 403);
    }

    await sequelize.query(
      `INSERT INTO visit_attachments (visit_id, file_name, original_name, file_type, file_size, file_path, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      {
        replacements: [req.params.id, req.file.filename, req.file.originalname, req.file.mimetype,
          req.file.size, req.file.path, req.user.id],
      }
    );
    return sendSuccess(res, 'File uploaded', { filename: req.file.originalname }, 201);
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};

const exportVisits = async (req, res) => {
  const { where, replacements } = buildVisitWhere(req.query, req.user.id, req.user.role);
  try {
    if (req.query.meeting_type === 'sampling_data') {
      const wb = new ExcelJS.Workbook();
      await buildSamplingDataWorksheet(wb, where, replacements, { onlySamplingVisits: true });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=sampling-data-report.xlsx');
      await wb.xlsx.write(res);
      return res.end();
    }

    const wb = new ExcelJS.Workbook();
    const { filename } = await buildVisitTypeWorksheet(wb, where, replacements, req.query.meeting_type);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await wb.xlsx.write(res);
    return res.end();
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};


const getVisitFilters = async (req, res) => {
  try {
    // 1. Fetch ASMs (users with role 'sales_manager' and status 'active')
    const [asms] = await sequelize.query(`
      SELECT u.id, u.full_name as name, u.region, u.area
      FROM users u
      JOIN roles r ON u.role_id = r.id
      WHERE r.name = 'sales_manager' AND u.deleted_at IS NULL AND u.status = 'active'
      ORDER BY u.full_name ASC
    `);

    // 2. Fetch Techs (users with role 'sales_executive' and status 'active')
    const [techs] = await sequelize.query(`
      SELECT u.id, u.full_name as name, u.manager_id, u.region, u.area,
             m.region as manager_region, m.full_name as manager_name
      FROM users u
      JOIN roles r ON u.role_id = r.id
      LEFT JOIN users m ON u.manager_id = m.id AND m.status = 'active' AND m.deleted_at IS NULL
      WHERE r.name = 'sales_executive' AND u.deleted_at IS NULL AND u.status = 'active'
      ORDER BY u.full_name ASC
    `);

    // 3. Fetch Farmers (assigned to active personnel at farmer OR tank level)
    let farmerWhere = "c.deleted_at IS NULL AND (c.assigned_salesperson_id IS NULL OR c.assigned_salesperson_id IN (SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL) OR EXISTS (SELECT 1 FROM ponds pa WHERE (pa.client_id = c.id OR pa.farmer_id = c.id) AND pa.deleted_at IS NULL AND pa.assigned_salesperson_id IN (SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL)))";
    const farmerReplacements = [];
    if (req.user.role === 'sales_executive') {
      farmerWhere += ` AND (
        EXISTS (
          SELECT 1 FROM ponds ps WHERE (ps.client_id = c.id OR ps.farmer_id = c.id) AND ps.deleted_at IS NULL
          AND (COALESCE(ps.assigned_salesperson_id, c.assigned_salesperson_id) = ? OR (ps.assigned_salesperson_id IS NULL AND c.assigned_salesperson_id IS NULL AND COALESCE(ps.created_by, c.created_by) = ?))
        )
        OR (
          NOT EXISTS (SELECT 1 FROM ponds p0 WHERE (p0.client_id = c.id OR p0.farmer_id = c.id) AND p0.deleted_at IS NULL)
          AND (c.assigned_salesperson_id = ? OR (c.assigned_salesperson_id IS NULL AND c.created_by = ?))
        )
      )`;
      farmerReplacements.push(req.user.id, req.user.id, req.user.id, req.user.id);
    }
    const [farmers] = await sequelize.query(`
      SELECT c.id, c.company_name as name, c.contact_person,
             c.assigned_salesperson_id, c.assigned_manager_id,
             c.village, c.city, c.district, c.state,
             sp.manager_id as sp_manager_id,
             COALESCE(m.region, sp_m.region, sp.region, c.district, c.city) as region,
             (
               SELECT GROUP_CONCAT(DISTINCT COALESCE(p.assigned_salesperson_id, c.assigned_salesperson_id))
               FROM ponds p WHERE (p.client_id = c.id OR p.farmer_id = c.id) AND p.deleted_at IS NULL
             ) as pond_salesperson_ids,
             (
               SELECT GROUP_CONCAT(DISTINCT COALESCE(p.assigned_manager_id, pu.manager_id, c.assigned_manager_id, sp.manager_id))
               FROM ponds p LEFT JOIN users pu ON p.assigned_salesperson_id = pu.id AND pu.deleted_at IS NULL AND pu.status = 'active'
               WHERE (p.client_id = c.id OR p.farmer_id = c.id) AND p.deleted_at IS NULL
             ) as pond_manager_ids,
             (
               SELECT GROUP_CONCAT(DISTINCT COALESCE(pu.region, pm.region, pu_m.region))
               FROM ponds p
               LEFT JOIN users pu ON p.assigned_salesperson_id = pu.id AND pu.deleted_at IS NULL AND pu.status = 'active'
               LEFT JOIN users pm ON p.assigned_manager_id = pm.id AND pm.deleted_at IS NULL AND pm.status = 'active'
               LEFT JOIN users pu_m ON pu.manager_id = pu_m.id AND pu_m.deleted_at IS NULL AND pu_m.status = 'active'
               WHERE (p.client_id = c.id OR p.farmer_id = c.id) AND p.deleted_at IS NULL
             ) as pond_regions
      FROM clients c
      LEFT JOIN users sp ON c.assigned_salesperson_id = sp.id AND sp.status = 'active' AND sp.deleted_at IS NULL
      LEFT JOIN users m ON c.assigned_manager_id = m.id AND m.status = 'active' AND m.deleted_at IS NULL
      LEFT JOIN users sp_m ON sp.manager_id = sp_m.id AND sp_m.status = 'active' AND sp_m.deleted_at IS NULL
      WHERE ${farmerWhere}
      ORDER BY c.company_name ASC
    `, { replacements: farmerReplacements });

    // 4. Derive distinct regions from ASMs, Techs, and Farmers
    const regionMap = new Map();
    const addRegion = (reg) => {
      if (!reg || !String(reg).trim()) return;
      const clean = String(reg).trim();
      const lower = clean.toLowerCase();
      if (!regionMap.has(lower)) {
        const formatted = clean.charAt(0).toUpperCase() + clean.slice(1);
        regionMap.set(lower, formatted);
      }
    };

    asms.forEach(a => addRegion(a.region));
    techs.forEach(t => { addRegion(t.region); addRegion(t.manager_region); });
    farmers.forEach(f => {
      addRegion(f.region);
      if (f.pond_regions) String(f.pond_regions).split(',').forEach(r => addRegion(r));
    });

    const regions = Array.from(regionMap.values()).sort((a, b) => a.localeCompare(b));

    const filteredTechs = req.user.role === 'sales_executive' ? techs.filter(t => t.id === req.user.id) : techs;
    const normalizedTechs = filteredTechs.map(t => {
      const reg = t.region || t.manager_region || '';
      return {
        id: t.id,
        name: t.name,
        manager_id: t.manager_id,
        region: reg ? (reg.charAt(0).toUpperCase() + reg.slice(1)) : '',
      };
    });

    const normalizedAsms = asms.map(a => {
      const reg = a.region || '';
      return {
        id: a.id,
        name: a.name,
        region: reg ? (reg.charAt(0).toUpperCase() + reg.slice(1)) : '',
      };
    });

    const normalizedFarmers = farmers.map(f => {
      const reg = f.region || '';
      const spIds = Array.from(new Set([
        f.assigned_salesperson_id,
        ...(f.pond_salesperson_ids ? String(f.pond_salesperson_ids).split(',') : []),
      ].map(x => Number(x)).filter(x => x > 0)));
      const mgrIds = Array.from(new Set([
        f.assigned_manager_id || f.sp_manager_id,
        ...(f.pond_manager_ids ? String(f.pond_manager_ids).split(',') : []),
      ].map(x => Number(x)).filter(x => x > 0)));
      const fRegions = Array.from(new Set([
        reg,
        ...(f.pond_regions ? String(f.pond_regions).split(',') : []),
      ].map(s => String(s || '').trim()).filter(Boolean).map(s => s.charAt(0).toUpperCase() + s.slice(1))));
      return {
        id: f.id,
        name: f.name || f.contact_person || `Farmer #${f.id}`,
        assigned_salesperson_id: f.assigned_salesperson_id,
        assigned_manager_id: f.assigned_manager_id || f.sp_manager_id,
        assigned_salesperson_ids: spIds,
        assigned_manager_ids: mgrIds,
        regions: fRegions,
        region: reg ? (reg.charAt(0).toUpperCase() + reg.slice(1)) : (fRegions[0] || ''),
      };
    });

    return sendSuccess(res, 'Visit filter options fetched', {
      regions,
      asms: normalizedAsms,
      techs: normalizedTechs,
      farmers: normalizedFarmers,
    });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};

const deleteVisit = async (req, res) => {
  if (!['super_admin', 'admin'].includes(req.user.role)) {
    return sendError(res, 'Only admins can delete visit logs.', 403);
  }
  const visitId = req.params.id;
  const t = await sequelize.transaction();
  try {
    const [visits] = await sequelize.query(
      'SELECT id FROM visits WHERE id = ? LIMIT 1',
      { replacements: [visitId], transaction: t }
    );
    if (!visits[0]) {
      await t.rollback();
      return sendError(res, 'Visit not found', 404);
    }

    // Detach any linked follow-ups and delete attachments if table exists
    try {
      await sequelize.query('UPDATE followups SET visit_id = NULL WHERE visit_id = ?', {
        replacements: [visitId],
        transaction: t,
      });
    } catch (e) {}
    try {
      await sequelize.query('DELETE FROM visit_attachments WHERE visit_id = ?', {
        replacements: [visitId],
        transaction: t,
      });
    } catch (e) {}

    await sequelize.query('DELETE FROM visits WHERE id = ?', {
      replacements: [visitId],
      transaction: t,
    });

    await t.commit();
    return sendSuccess(res, 'Visit deleted permanently', { id: visitId });
  } catch (err) {
    await t.rollback();
    return sendError(res, err.message, 500);
  }
};

module.exports = {
  getVisitFilters, listVisits, createVisit, getVisit, updateVisit, deleteVisit, approveVisit, uploadAttachment, exportVisits };
