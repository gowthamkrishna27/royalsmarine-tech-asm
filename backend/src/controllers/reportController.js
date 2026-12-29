const ExcelJS = require('exceljs');
const sequelize = require('../config/database');
const { sendSuccess, sendError } = require('../utils/response');
const { buildSamplingDataWorksheet } = require('../utils/samplingExport');
const { buildHarvestDataWorksheet } = require('../utils/harvestExport');

const salespersonVisitReport = async (req, res) => {
  const { from_date, to_date, salesperson_id, region, asm_id, technician_id, farmer_id } = req.query;
  const targetTechId = technician_id || salesperson_id;

  let where = "v.deleted_at IS NULL AND u.status = 'active' AND u.deleted_at IS NULL";
  const replacements = [];
  if (from_date) { where += ' AND v.visit_date >= ?'; replacements.push(from_date); }
  if (to_date) { where += ' AND v.visit_date <= ?'; replacements.push(to_date); }
  if (farmer_id) { where += ' AND v.client_id = ?'; replacements.push(farmer_id); }
  if (region && String(region).trim()) {
    const reg = String(region).trim();
    where += ` AND (
      LOWER(TRIM(COALESCE(u.region, ''))) = LOWER(TRIM(?))
      OR LOWER(TRIM(COALESCE(m.region, ''))) = LOWER(TRIM(?))
      OR LOWER(TRIM(COALESCE(c.district, ''))) = LOWER(TRIM(?))
      OR LOWER(TRIM(COALESCE(c.city, ''))) = LOWER(TRIM(?))
      OR LOWER(TRIM(COALESCE(c.area, ''))) = LOWER(TRIM(?))
    )`;
    replacements.push(reg, reg, reg, reg, reg);
  }
  if (asm_id) {
    where += ` AND (
      u.manager_id = ?
      OR v.salesperson_id = ?
      OR c.assigned_manager_id = ?
      OR u.id IN (SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL)
    )`;
    replacements.push(asm_id, asm_id, asm_id, asm_id);
  }
  if (targetTechId) {
    where += ' AND v.salesperson_id = ?';
    replacements.push(targetTechId);
  }

  // Data isolation: Sales executive can only see their own visits
  if (req.user.role === 'sales_executive') {
    where += ' AND v.salesperson_id = ?';
    replacements.push(req.user.id);
  } else if (req.user.role === 'sales_manager') {
    if (targetTechId) {
      where += ' AND (v.salesperson_id = ? OR u.manager_id = ? OR c.assigned_manager_id = ? OR v.salesperson_id IN (SELECT id FROM users WHERE manager_id = ?))';
      replacements.push(req.user.id, req.user.id, req.user.id, req.user.id);
    } else {
      where += ' AND (v.salesperson_id = ? OR u.manager_id = ? OR c.assigned_manager_id = ? OR v.salesperson_id IN (SELECT id FROM users WHERE manager_id = ?))';
      replacements.push(req.user.id, req.user.id, req.user.id, req.user.id);
    }
  }

  try {
    const [data] = await sequelize.query(
      `SELECT u.full_name as salesperson, COUNT(v.id) as total_visits
       FROM visits v
       JOIN users u ON v.salesperson_id = u.id
       LEFT JOIN users m ON u.manager_id = m.id
       LEFT JOIN clients c ON v.client_id = c.id
       WHERE ${where} GROUP BY u.id, u.full_name ORDER BY total_visits DESC`,
      { replacements }
    );
    return sendSuccess(res, 'Salesperson visit report', data);
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};


const followupReport = async (req, res) => {
  const { from_date, to_date, salesperson_id, status, region, asm_id, technician_id, farmer_id } = req.query;
  const targetTechId = technician_id || salesperson_id;

  let where = 'f.deleted_at IS NULL AND u.status = \'active\' AND u.deleted_at IS NULL';
  const replacements = [];
  if (from_date) { where += ' AND f.followup_date >= ?'; replacements.push(from_date); }
  if (to_date) { where += ' AND f.followup_date <= ?'; replacements.push(to_date); }
  if (status) { where += ' AND f.status = ?'; replacements.push(status); }
  if (farmer_id) { where += ' AND f.client_id = ?'; replacements.push(farmer_id); }
  if (region && String(region).trim()) {
    const reg = String(region).trim();
    where += ` AND (
      LOWER(TRIM(COALESCE(u.region, ''))) = LOWER(TRIM(?))
      OR LOWER(TRIM(COALESCE(m.region, ''))) = LOWER(TRIM(?))
      OR LOWER(TRIM(COALESCE(c.district, ''))) = LOWER(TRIM(?))
      OR LOWER(TRIM(COALESCE(c.city, ''))) = LOWER(TRIM(?))
      OR LOWER(TRIM(COALESCE(c.area, ''))) = LOWER(TRIM(?))
    )`;
    replacements.push(reg, reg, reg, reg, reg);
  }
  if (asm_id) {
    where += ` AND (
      u.manager_id = ?
      OR f.assigned_salesperson_id = ?
      OR c.assigned_manager_id = ?
      OR u.id IN (SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL)
    )`;
    replacements.push(asm_id, asm_id, asm_id, asm_id);
  }
  if (targetTechId) {
    where += ' AND f.assigned_salesperson_id = ?';
    replacements.push(targetTechId);
  }

  // Data isolation: Sales executive can only see their assigned followups
  if (req.user.role === 'sales_executive') {
    where += ' AND (f.assigned_salesperson_id = ? OR (f.assigned_salesperson_id IS NULL AND f.created_by = ?))';
    replacements.push(req.user.id, req.user.id);
  } else if (req.user.role === 'sales_manager') {
    if (targetTechId) {
      where += ' AND (f.assigned_salesperson_id = ? OR u.manager_id = ? OR c.assigned_manager_id = ? OR f.assigned_salesperson_id IN (SELECT id FROM users WHERE manager_id = ?))';
      replacements.push(req.user.id, req.user.id, req.user.id, req.user.id);
    } else {
      where += ' AND (f.assigned_salesperson_id = ? OR u.manager_id = ? OR c.assigned_manager_id = ? OR f.assigned_salesperson_id IN (SELECT id FROM users WHERE manager_id = ?))';
      replacements.push(req.user.id, req.user.id, req.user.id, req.user.id);
    }
  }

  try {
    const [data] = await sequelize.query(
      `SELECT u.full_name as salesperson,
              SUM(CASE WHEN f.status='completed' THEN 1 ELSE 0 END) as completed,
              SUM(CASE WHEN f.status='overdue' THEN 1 ELSE 0 END) as overdue,
              SUM(CASE WHEN f.status='pending' THEN 1 ELSE 0 END) as pending,
              COUNT(*) as total
       FROM followups f
       JOIN users u ON f.assigned_salesperson_id = u.id
       LEFT JOIN users m ON u.manager_id = m.id
       LEFT JOIN clients c ON f.client_id = c.id
       WHERE ${where} GROUP BY u.id, u.full_name`,
      { replacements }
    );
    return sendSuccess(res, 'Follow-up report', data);
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};

const billingReport = async (req, res) => {
  return sendSuccess(res, 'Billing report', { clientBilling: [], overduePayments: [] });
};

const exportReport = async (req, res) => {
  const { type, from_date, to_date, region, asm_id, technician_id, farmer_id, client_id, meeting_type, district } = req.query;
  const targetFarmerId = farmer_id || client_id;

  try {
    let data = [], headers = [], filename = 'report.xlsx';

    let baseWhere = "v.deleted_at IS NULL AND sp.status = 'active' AND sp.deleted_at IS NULL";
    const replacements = [];
    if (from_date) { baseWhere += ' AND v.visit_date >= ?'; replacements.push(from_date); }
    if (to_date) { baseWhere += ' AND v.visit_date <= ?'; replacements.push(to_date); }
    if (targetFarmerId) { baseWhere += ' AND v.client_id = ?'; replacements.push(targetFarmerId); }
    if (meeting_type) { baseWhere += ' AND v.meeting_type = ?'; replacements.push(meeting_type); }

    const targetTechId = technician_id || req.query.salesperson_id;
    const targetDistrict = district || req.query.district;
    if (targetDistrict && String(targetDistrict).trim()) {
      baseWhere += ' AND LOWER(TRIM(COALESCE(c.district, \'\'))) = LOWER(TRIM(?))';
      replacements.push(String(targetDistrict).trim());
    }

    if (region && String(region).trim()) {
      const reg = String(region).trim();
      baseWhere += ` AND (
        LOWER(TRIM(COALESCE(sp.region, ''))) = LOWER(TRIM(?))
        OR sp.manager_id IN (SELECT id FROM users WHERE LOWER(TRIM(region)) = LOWER(TRIM(?)) AND deleted_at IS NULL)
        OR LOWER(TRIM(COALESCE(c.district, ''))) = LOWER(TRIM(?))
        OR LOWER(TRIM(COALESCE(c.city, ''))) = LOWER(TRIM(?))
        OR LOWER(TRIM(COALESCE(c.area, ''))) = LOWER(TRIM(?))
      )`;
      replacements.push(reg, reg, reg, reg, reg);
    }
    if (asm_id) {
      baseWhere += ` AND (
        sp.manager_id = ?
        OR v.salesperson_id = ?
        OR c.assigned_manager_id = ?
        OR sp.id IN (SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL)
      )`;
      replacements.push(asm_id, asm_id, asm_id, asm_id);
    }
    if (targetTechId) {
      baseWhere += ' AND v.salesperson_id = ?';
      replacements.push(targetTechId);
    }

    if (req.user.role === 'sales_executive') {
      baseWhere += ' AND v.salesperson_id = ?';
      replacements.push(req.user.id);
    } else if (req.user.role === 'sales_manager') {
      baseWhere += ' AND (v.salesperson_id = ? OR sp.manager_id = ? OR c.assigned_manager_id = ? OR v.salesperson_id IN (SELECT id FROM users WHERE manager_id = ?))';
      replacements.push(req.user.id, req.user.id, req.user.id, req.user.id);
    }

    if (type === 'sampling_data') {
      const wb = new ExcelJS.Workbook();
      await buildSamplingDataWorksheet(wb, baseWhere, replacements, { onlySamplingVisits: true });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=sampling-data-report.xlsx');
      await wb.xlsx.write(res);
      return res.end();
    }

    if (type === 'farmer_report') {
      const wb = new ExcelJS.Workbook();
      let farmerName = 'Farmer';
      if (targetFarmerId) {
        const [cRows] = await sequelize.query('SELECT company_name, city, mobile, contact_person FROM clients WHERE id = ?', { replacements: [targetFarmerId] });
        if (cRows && cRows.length > 0) {
          farmerName = cRows[0].company_name || cRows[0].contact_person || 'Farmer';
        }
      }

      // Sheet 1: Visits
      const wsVisits = wb.addWorksheet('Visits');
      const visitHeaders = ['Date', 'Farmer', 'City', 'Tank / Pond', 'Meeting Type', 'Outcome', 'Remarks', 'Status', 'Technical Executive'];
      wsVisits.addRow(visitHeaders);
      wsVisits.getRow(1).font = { bold: true };

      const [visitRows] = await sequelize.query(
        `SELECT v.visit_date, sp.full_name, c.company_name, c.city, v.tank_number, v.meeting_type, v.visit_outcome, v.remarks, v.approval_status
         FROM visits v
         JOIN clients c ON v.client_id = c.id
         JOIN users sp ON v.salesperson_id = sp.id
         WHERE ${baseWhere}
         ORDER BY v.visit_date DESC`,
        { replacements }
      );

      visitRows.forEach(r => {
        wsVisits.addRow([
          r.visit_date,
          r.company_name,
          r.city || '—',
          r.tank_number || '—',
          r.meeting_type ? r.meeting_type.replace(/_/g, ' ') : '—',
          r.visit_outcome || '—',
          r.remarks || '—',
          r.approval_status || '—',
          r.full_name
        ]);
      });

      // Sheet 2: Harvest Data (exact template format with live formulas)
      await buildHarvestDataWorksheet(wb, baseWhere, replacements);

      wsVisits.columns.forEach(column => {
        let maxLength = 0;
        column.eachCell({ includeEmpty: true }, cell => {
          const val = cell.value ? String(cell.value) : '';
          maxLength = Math.max(maxLength, val.length);
        });
        column.width = Math.max(maxLength + 3, 12);
      });

      const safeName = farmerName.replace(/[^a-z0-9]/gi, '_');
      filename = `${safeName}_report.xlsx`;

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
      await wb.xlsx.write(res);
      return res.end();
    }

    if (type === 'partial_harvest') {
      headers = [
        'Harvest Date',
        'Farmer Name',
        'City',
        'Tank / Pond',
        'Harvest #',
        'DOC',
        'Count',
        'ABW (g)',
        'Quantity (kg)',
        'Biomass (kg)',
        'Remarks',
        'Technical Executive'
      ];
      filename = 'partial-harvest-report.xlsx';

      const [rows] = await sequelize.query(
        `SELECT v.id, v.visit_date, v.tank_number, v.harvest_details,
                c.company_name, c.city,
                sp.full_name as salesperson_name
         FROM visits v
         JOIN clients c ON v.client_id = c.id
         JOIN users sp ON v.salesperson_id = sp.id
         WHERE ${baseWhere} AND v.harvest_details IS NOT NULL AND v.harvest_details != ''
         ORDER BY v.visit_date DESC, v.id DESC`,
        { replacements }
      );

      for (const r of rows) {
        let hd = r.harvest_details;
        if (typeof hd === 'string') { try { hd = JSON.parse(hd); } catch (e) { } }
        if (hd && typeof hd === 'object') {
          const partials = Array.isArray(hd.partial_harvests) ? hd.partial_harvests : (hd.partial_harvest ? [hd.partial_harvest] : []);
          for (let i = 0; i < partials.length; i++) {
            const p = partials[i];
            data.push([
              p.date || r.visit_date,
              r.company_name,
              r.city || '—',
              r.tank_number || '—',
              p.harvest_no || (i + 1),
              p.doc || '—',
              p.count || '—',
              p.abw ? `${p.abw} g` : '—',
              p.harvested_quantity ? `${p.harvested_quantity} kg` : '—',
              p.harvested_biomass ? `${p.harvested_biomass} kg` : '—',
              p.remarks || '—',
              r.salesperson_name
            ]);
          }
        }
      }
    } else if (type === 'final_harvest') {
      headers = [
        'Final Harvest Date',
        'Farmer Name',
        'City',
        'Tank / Pond',
        'DOC',
        'Count',
        'ABW (g)',
        'Quantity (kg)',
        'Biomass (kg)',
        'Total Feed (kg)',
        'Total Biomass Avg (kg)',
        'FCR',
        'Total Count',
        'Survival Rate',
        'Technical Executive'
      ];
      filename = 'final-harvest-report.xlsx';

      const [rows] = await sequelize.query(
        `SELECT v.id, v.visit_date, v.tank_number, v.harvest_details,
                c.company_name, c.city,
                sp.full_name as salesperson_name
         FROM visits v
         JOIN clients c ON v.client_id = c.id
         JOIN users sp ON v.salesperson_id = sp.id
         WHERE ${baseWhere} AND v.harvest_details IS NOT NULL AND v.harvest_details != ''
         ORDER BY v.visit_date DESC, v.id DESC`,
        { replacements }
      );

      for (const r of rows) {
        let hd = r.harvest_details;
        if (typeof hd === 'string') { try { hd = JSON.parse(hd); } catch (e) { } }
        if (hd && typeof hd === 'object' && hd.final_harvest && typeof hd.final_harvest === 'object') {
          const fh = hd.final_harvest;
          const hasData = Object.values(fh).some(val => val !== null && val !== undefined && val !== '');
          if (hasData) {
            const derived = hd.derived || {};
            data.push([
              fh.date || r.visit_date,
              r.company_name,
              r.city || '—',
              r.tank_number || '—',
              fh.doc || '—',
              fh.count || '—',
              fh.abw ? `${fh.abw} g` : '—',
              fh.harvested_quantity ? `${fh.harvested_quantity} kg` : '—',
              fh.harvested_biomass ? `${fh.harvested_biomass} kg` : '—',
              derived.totalFeed || derived.total_feed || '—',
              derived.avgBiomass || derived.total_biomass || '—',
              derived.fcr || '—',
              derived.totalCount || fh.count || '—',
              derived.survival || derived.survival_percentage || '—',
              r.salesperson_name
            ]);
          }
        }
      }
    } else if (type === 'harvest_data') {
      const wb = new ExcelJS.Workbook();
      await buildHarvestDataWorksheet(wb, baseWhere, replacements);

      // Sheet 2: Sampling & Growth Data Sheet
      await buildSamplingDataWorksheet(wb, baseWhere, replacements, { onlySamplingVisits: false });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=harvest-data-report.xlsx`);
      await wb.xlsx.write(res);
      return res.end();
    } else if (type === 'visits') {
      let empHeader = 'EMP NAME';
      let selectedAsmName = '';
      if (technician_id || req.query.salesperson_id) {
        empHeader = 'TECHNICIAN NAME';
      } else if (asm_id) {
        empHeader = 'ASM NAME';
      }

      let filename = 'visits-report.xlsx';
      if (targetFarmerId) {
        const [cNameRow] = await sequelize.query('SELECT company_name FROM clients WHERE id = ?', { replacements: [targetFarmerId] });
        if (cNameRow && cNameRow[0]?.company_name) {
          filename = `${cNameRow[0].company_name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_report.xlsx`;
        }
      } else if (technician_id || req.query.salesperson_id) {
        const [techRow] = await sequelize.query('SELECT full_name FROM users WHERE id = ?', { replacements: [technician_id || req.query.salesperson_id] });
        if (techRow && techRow[0]?.full_name) {
          filename = `${techRow[0].full_name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_technician_report.xlsx`;
        }
      } else if (asm_id) {
        const [asmRow] = await sequelize.query('SELECT full_name FROM users WHERE id = ?', { replacements: [asm_id] });
        if (asmRow && asmRow[0]?.full_name) {
          selectedAsmName = asmRow[0].full_name;
          filename = `${asmRow[0].full_name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_asm_report.xlsx`;
        }
      }

      const [rows] = await sequelize.query(
        `SELECT v.id, v.visit_date, v.tank_number, v.tank_id,
                v.feeding_details, v.water_quality, v.remarks as visit_remarks,
                v.meeting_highlights, v.visit_outcome, v.harvest_details,
                c.id as client_id, c.company_name, c.contact_person, c.mobile as farmer_mobile,
                c.village, c.district, c.area as client_area,
                sp.id as salesperson_id, sp.full_name as salesperson_name, sp.area as tech_area, sp.region as tech_region,
                COALESCE(pm.id, cm.id, sm.id) as manager_id,
                COALESCE(pm.full_name, cm.full_name, sm.full_name) as manager_name,
                COALESCE(pm.region, cm.region, sm.region) as manager_region,
                p.id as pond_id, p.pond_name, p.area_acres, p.area as pond_area,
                p.location as pond_location,
                p.water_source, p.water_type, p.salinity as pond_salinity, p.soil_type,
                p.seed_date, p.stocking_quantity_lakhs, p.doc as pond_doc, p.abw as pond_abw,
                p.fcr as pond_fcr, p.remarks as pond_remarks
         FROM visits v
         JOIN clients c ON v.client_id = c.id
         JOIN users sp ON v.salesperson_id = sp.id
         LEFT JOIN ponds p ON (v.tank_id = p.id OR (v.client_id = p.client_id AND v.tank_number = p.tank_number))
         LEFT JOIN users pm ON pm.id = p.assigned_manager_id AND pm.status = 'active' AND pm.deleted_at IS NULL
         LEFT JOIN users cm ON cm.id = c.assigned_manager_id AND cm.status = 'active' AND cm.deleted_at IS NULL
         LEFT JOIN users sm ON sm.id = sp.manager_id AND sm.status = 'active' AND sm.deleted_at IS NULL
         WHERE ${baseWhere}
         ORDER BY v.visit_date DESC, v.id DESC`,
        { replacements }
      );

      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Report');

      // Row 1: empty row
      ws.addRow(new Array(21).fill(''));
      // Row 2: empty row
      ws.addRow(new Array(21).fill(''));

      // Row 3: Standard Headers
      const visitHeaders = [
        '',
        'AREA',
        'DATE',
        empHeader,
        'FAR NAME',
        'VILLAGE',
        'PHONE',
        'POND NO',
        'ACRES',
        'SEED LAKH',
        'DOC',
        'ABW GRM',
        'DAY FEED KG',
        'TCF KGS',
        'CH TR FEED GRM',
        'CH TR HRS',
        'SALINITY',
        'REMARAK',
        'OBSERVATION',
        'OBSERVATIONS',
        '              REMARK'
      ];
      const r3 = ws.addRow(visitHeaders);
      r3.font = { bold: true };

      for (const r of rows) {
        let fd = r.feeding_details;
        let wq = r.water_quality;
        let hd = r.harvest_details;
        try { if (typeof fd === 'string') fd = JSON.parse(fd); } catch (e) { }
        try { if (typeof wq === 'string') wq = JSON.parse(wq); } catch (e) { }
        try { if (typeof hd === 'string') hd = JSON.parse(hd); } catch (e) { }

        const area = (r.client_area || r.tech_area || r.tech_region || r.manager_region || r.district || '').trim();
        const date = r.visit_date ? String(r.visit_date).slice(0, 10) : '';

        let empName = r.salesperson_name || '';
        if (empHeader === 'ASM NAME') {
          empName = selectedAsmName || r.manager_name || r.salesperson_name || '';
        } else if (empHeader === 'TECHNICIAN NAME') {
          empName = r.salesperson_name || '';
        } else {
          // Default / EMP NAME: whoever performed the visit/tests
          empName = r.salesperson_name || '';
        }

        const farName = r.company_name || r.contact_person || '';
        const village = r.village || '';
        const phone = r.farmer_mobile || '';
        const pondNo = r.tank_number || r.pond_name || '';
        const acres = parseFloat(r.area_acres || r.pond_area || 0) || '';
        const seedLakh = parseFloat(r.stocking_quantity_lakhs) || '';
        const doc = r.pond_doc || hd?.doc || (hd?.final_harvest?.doc) || '';
        const abw = r.pond_abw || hd?.abw || (hd?.final_harvest?.abw) || '';
        const dayFeed = fd?.daily_feed || fd?.day_feed || fd?.feed_quantity || '';
        const tcf = fd?.total_feed || fd?.cumulative_feed || hd?.derived?.total_feed || '';
        const chTrFeed = fd?.check_tray_feed || fd?.tray_feed || fd?.check_tray || '';
        const chTrHrs = fd?.check_tray_hours || fd?.tray_hours || fd?.check_tray_time || '';
        const salinity = wq?.salinity || r.pond_salinity || '';

        const remarksText = (r.visit_remarks || hd?.remarks || (hd?.final_harvest?.remarks) || r.pond_remarks || '').trim();
        const obs1 = (r.meeting_highlights || '').trim();
        const obs2 = (r.visit_outcome || '').trim();
        const hasRemark = Boolean(remarksText || obs1 || obs2);
        const remarak = hasRemark ? 'Yes' : 'No';

        ws.addRow([
          '',
          area,
          date,
          empName,
          farName,
          village,
          phone,
          pondNo,
          acres,
          seedLakh,
          doc,
          abw,
          dayFeed,
          tcf,
          chTrFeed,
          chTrHrs,
          salinity,
          remarak,
          obs1,
          obs2,
          remarksText
        ]);
      }

      // Auto-fit column widths
      ws.columns.forEach(column => {
        let maxLength = 0;
        column.eachCell({ includeEmpty: true }, cell => {
          const val = cell.value ? String(cell.value) : '';
          maxLength = Math.max(maxLength, val.length);
        });
        column.width = Math.max(maxLength + 2, 10);
      });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
      await wb.xlsx.write(res);
      return res.end();
    } else {
      headers = [
        'S. No',
        'Due Date',
        'Farmer Name',
        'Phone',
        'Village',
        'District',
        'Followup Title',
        'Technical Executive',
        'Done By',
        'Priority',
        'Status',
        'Remarks / Notes'
      ];
      filename = 'followup-report.xlsx';
      if (targetFarmerId) {
        const [cNameRow] = await sequelize.query('SELECT company_name FROM clients WHERE id = ?', { replacements: [targetFarmerId] });
        if (cNameRow && cNameRow[0]?.company_name) {
          filename = `${cNameRow[0].company_name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_followup_report.xlsx`;
        }
      } else if (targetTechId) {
        const [techRow] = await sequelize.query('SELECT full_name FROM users WHERE id = ?', { replacements: [targetTechId] });
        if (techRow && techRow[0]?.full_name) {
          filename = `${techRow[0].full_name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_tech_followup_report.xlsx`;
        }
      } else if (asm_id) {
        const [asmRow] = await sequelize.query('SELECT full_name FROM users WHERE id = ?', { replacements: [asm_id] });
        if (asmRow && asmRow[0]?.full_name) {
          filename = `${asmRow[0].full_name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_asm_followup_report.xlsx`;
        }
      }

      let where = 'f.deleted_at IS NULL';
      const fuReplacements = [];
      if (from_date) { where += ' AND f.followup_date >= ?'; fuReplacements.push(from_date); }
      if (to_date) { where += ' AND f.followup_date <= ?'; fuReplacements.push(to_date); }
      if (targetFarmerId) { where += ' AND f.client_id = ?'; fuReplacements.push(targetFarmerId); }
      if (targetTechId) { where += ' AND (f.assigned_salesperson_id = ? OR (f.assigned_salesperson_id IS NULL AND f.created_by = ?))'; fuReplacements.push(targetTechId, targetTechId); }
      if (asm_id) {
        where += ` AND (
          sp.manager_id = ?
          OR f.assigned_salesperson_id = ?
          OR c.assigned_manager_id = ?
          OR f.assigned_salesperson_id IN (SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL)
        )`;
        fuReplacements.push(asm_id, asm_id, asm_id, asm_id);
      }
      if (region && String(region).trim()) {
        const reg = String(region).trim();
        where += ` AND (
          LOWER(TRIM(COALESCE(sp.region, ''))) = LOWER(TRIM(?))
          OR sp.manager_id IN (SELECT id FROM users WHERE LOWER(TRIM(region)) = LOWER(TRIM(?)) AND deleted_at IS NULL)
          OR LOWER(TRIM(COALESCE(c.district, ''))) = LOWER(TRIM(?))
          OR LOWER(TRIM(COALESCE(c.city, ''))) = LOWER(TRIM(?))
          OR LOWER(TRIM(COALESCE(c.area, ''))) = LOWER(TRIM(?))
        )`;
        fuReplacements.push(reg, reg, reg, reg, reg);
      }

      if (req.user.role === 'sales_executive') {
        where += ' AND (f.assigned_salesperson_id = ? OR (f.assigned_salesperson_id IS NULL AND f.created_by = ?))';
        fuReplacements.push(req.user.id, req.user.id);
      } else if (req.user.role === 'sales_manager') {
        if (targetTechId) {
          where += ' AND (f.assigned_salesperson_id = ? OR (f.assigned_salesperson_id IS NULL AND f.created_by = ?))';
          fuReplacements.push(targetTechId, targetTechId);
        } else {
          where += ' AND (f.assigned_salesperson_id = ? OR f.assigned_salesperson_id IN (SELECT id FROM users WHERE manager_id = ?))';
          fuReplacements.push(req.user.id, req.user.id);
        }
      }

      const [rows] = await sequelize.query(
        `SELECT f.id, f.title, f.followup_date, f.priority, f.status, f.remarks, f.completion_notes,
                COALESCE(c.company_name, c.contact_person, '—') as company_name,
                c.mobile as farmer_mobile, c.village, c.district,
                COALESCE(sp.full_name, '—') as salesperson_name,
                COALESCE(
                  admin_user.full_name,
                  v_sp.full_name,
                  v_cb.full_name,
                  CASE WHEN LOWER(f.status) = 'completed' THEN sp.full_name ELSE NULL END,
                  CASE WHEN LOWER(f.status) = 'completed' THEN cr.full_name ELSE NULL END
                ) as completed_by_name
         FROM followups f
         LEFT JOIN clients c ON f.client_id = c.id
         LEFT JOIN users sp ON f.assigned_salesperson_id = sp.id
         LEFT JOIN users m ON sp.manager_id = m.id
         LEFT JOIN users admin_user ON f.completed_by = admin_user.id
         LEFT JOIN visits v ON f.visit_id = v.id
         LEFT JOIN users v_sp ON v.salesperson_id = v_sp.id
         LEFT JOIN users v_cb ON v.created_by = v_cb.id
         LEFT JOIN users cr ON f.created_by = cr.id
         WHERE ${where}
         ORDER BY f.followup_date DESC, f.id DESC`,
        { replacements: fuReplacements }
      );
      const toDateStr = (val) => {
        if (!val) return '';
        if (val instanceof Date) {
          if (Number.isNaN(val.getTime())) return '';
          const y = val.getFullYear();
          const m = String(val.getMonth() + 1).padStart(2, '0');
          const d = String(val.getDate()).padStart(2, '0');
          return `${y}-${m}-${d}`;
        }
        const s = String(val).trim();
        const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
        return s.slice(0, 10);
      };

      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Follow-Ups');
      const thinBorder = {
        top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      };

      // Summary counts
      let completedCount = 0;
      let pendingCount = 0;
      let overdueCount = 0;
      rows.forEach(r => {
        const st = String(r.status || '').toLowerCase();
        if (st === 'completed') completedCount += 1;
        else if (st === 'overdue') overdueCount += 1;
        else pendingCount += 1;
      });

      // Row 1: Title banner
      ws.addRow(new Array(headers.length).fill(''));
      ws.mergeCells(1, 1, 1, headers.length);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = 'Follow-Ups Report';
      titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(1).height = 28;

      // Row 2: Summary bar
      const summaryText = `Total: ${rows.length}   |   Completed: ${completedCount}   |   Pending: ${pendingCount}   |   Overdue: ${overdueCount}` +
        (from_date || to_date ? `   |   Date Range: ${from_date || 'Start'} to ${to_date || 'Present'}` : '');
      ws.addRow(new Array(headers.length).fill(''));
      ws.mergeCells(2, 1, 2, headers.length);
      const summaryCell = ws.getCell(2, 1);
      summaryCell.value = summaryText;
      summaryCell.font = { bold: true, size: 10, color: { argb: 'FF334155' } };
      summaryCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      summaryCell.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(2).height = 20;

      // Row 3: Column headers
      const headerRow = ws.addRow(headers);
      headerRow.height = 26;
      for (let c = 1; c <= headers.length; c += 1) {
        const cell = headerRow.getCell(c);
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = thinBorder;
      }

      // Data rows
      rows.forEach((r, idx) => {
        const statusUpper = String(r.status || 'pending').toUpperCase();
        const priorityUpper = String(r.priority || 'medium').toUpperCase();
        const dataRow = ws.addRow([
          idx + 1,
          toDateStr(r.followup_date) || '—',
          r.company_name,
          r.farmer_mobile || '—',
          r.village || '—',
          r.district || '—',
          r.title || '—',
          r.salesperson_name,
          r.completed_by_name || (String(r.status || '').toLowerCase() === 'completed' ? r.salesperson_name : '—'),
          priorityUpper,
          statusUpper,
          r.completion_notes || r.remarks || '—',
        ]);
        const isEven = idx % 2 === 1;
        for (let c = 1; c <= headers.length; c += 1) {
          const cell = dataRow.getCell(c);
          cell.border = thinBorder;
          cell.font = { size: 10, color: { argb: 'FF1E293B' } };
          cell.alignment = {
            vertical: 'middle',
            horizontal: [1, 2, 4, 10, 11].includes(c) ? 'center' : 'left',
            wrapText: c === 7 || c === 12,
          };
          if (isEven) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
          }
          if (c === 11) {
            if (statusUpper === 'COMPLETED') {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
              cell.font = { bold: true, size: 10, color: { argb: 'FF166534' } };
            } else if (statusUpper === 'OVERDUE') {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
              cell.font = { bold: true, size: 10, color: { argb: 'FF991B1B' } };
            } else {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
              cell.font = { bold: true, size: 10, color: { argb: 'FF92400E' } };
            }
          }
        }
      });

      const widths = [8, 13, 24, 14, 15, 15, 24, 20, 20, 12, 13, 30];
      widths.forEach((w, idx) => {
        ws.getColumn(idx + 1).width = w;
      });
      ws.views = [{ state: 'frozen', ySplit: 3 }];
      ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: headers.length } };

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
      await wb.xlsx.write(res);
      return res.end();
    }

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Report');
    ws.addRow(headers);
    const r1 = ws.getRow(1);
    r1.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    r1.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' }
    };
    r1.height = 24;
    data.forEach(row => ws.addRow(row));

    // Auto-fit column widths
    ws.columns.forEach(column => {
      let maxLength = 0;
      column.eachCell({ includeEmpty: true }, cell => {
        const val = cell.value ? String(cell.value) : '';
        maxLength = Math.max(maxLength, val.length);
      });
      column.width = Math.max(maxLength + 3, 12);
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
    await wb.xlsx.write(res);
    return res.end();
  } catch (err) {
    return sendError(res, err.message, 500);
  }
};

const brandReport = async (req, res) => {
  const { from_date, to_date, brand_id } = req.query;
  try {
    let where = 'b.deleted_at IS NULL';
    const replacements = [];
    if (brand_id) {
      where += ' AND b.id = ?';
      replacements.push(brand_id);
    }

    let visitWhere = 'v.deleted_at IS NULL';
    if (from_date) {
      visitWhere += ' AND v.visit_date >= ?';
      replacements.push(from_date);
    }
    if (to_date) {
      visitWhere += ' AND v.visit_date <= ?';
      replacements.push(to_date);
    }

    if (req.user.role === 'sales_executive') {
      visitWhere += ' AND v.salesperson_id = ?';
      replacements.push(req.user.id);
    } else if (req.user.role === 'sales_manager') {
      visitWhere += ' AND (v.salesperson_id = ? OR v.salesperson_id IN (SELECT id FROM users WHERE manager_id = ?))';
      replacements.push(req.user.id, req.user.id);
    }

    const [data] = await sequelize.query(
      `SELECT b.id as brand_id, b.name as brand_name,
         COUNT(v.id) as total_visits
       FROM brands b
       LEFT JOIN visit_brands vb ON b.id = vb.brand_id
       LEFT JOIN visits v ON vb.visit_id = v.id AND ${visitWhere}
       WHERE ${where}
       GROUP BY b.id, b.name
       ORDER BY total_visits DESC`,
      { replacements }
    );
    return sendSuccess(res, 'Brand report', data);
  } catch (err) { return sendError(res, err.message, 500); }
};

const momReport = async (req, res) => {
  return sendSuccess(res, 'Month-over-month report', []);
};
const productMovementReport = async (req, res) => {
  return sendSuccess(res, 'Product movement report', { top_products: [], category_movement: [] });
};

module.exports = { salespersonVisitReport, followupReport, billingReport, exportReport, brandReport, momReport, productMovementReport };
