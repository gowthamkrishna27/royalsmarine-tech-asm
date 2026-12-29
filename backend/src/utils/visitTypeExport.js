const sequelize = require('../config/database');

const MEETING_TYPE_LABELS = {
  casual: 'Casual Visit',
  water_quality: 'Water Quality',
  feeding_details: 'Feeding Details',
  medication_details: 'Medication & Treatments',
  disease: 'Disease',
  partial_harvest: 'Partial Harvest',
  final_harvest: 'Final Harvest',
  harvest_details: 'Harvest Details',
  sampling_data: 'Sampling Data',
  all: 'All Details (Full Inspection)',
  follow_up: 'Follow-up',
  cold_call: 'Cold Call',
  order_discussion: 'Order Discussion',
  other: 'Other',
};

const safeParse = (val) => {
  if (!val) return null;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return null;
  }
};

const fmtDate = (val) => {
  if (!val) return '';
  return String(val).slice(0, 10);
};

const colLetter = (n) => {
  let s = '';
  let num = n;
  while (num > 0) {
    const rem = (num - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    num = Math.floor((num - 1) / 26);
  }
  return s;
};

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
};

const getColumnDefs = (meetingType) => {
  const base = ['Date', 'Time', 'Farmer', 'Tank / Pond', 'Technical Executive'];
  switch (meetingType) {
    case 'water_quality':
      return [
        ...base,
        'Test Date',
        'DOC',
        'Salinity (ppt)',
        'pH',
        'Alkalinity (ppm)',
        'Hardness (ppm)',
        'Ammonia (ppm)',
        'Nitrite (ppm)',
        'DO (ppm)',
        'Potassium (K)',
        'H2S (ppm)',
        'Chlorine (Cl)',
        'Iron (Fe)',
        'Water Colour',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
      ];
    case 'feeding_details':
      return [
        ...base,
        'DOC',
        'Feeding Date',
        'Seed Qty (Lakhs)',
        'ABW (g)',
        'Daily Feed (kg)',
        'Cumulative Feed (kg)',
        'Total Biomass (kg)',
        'FCR',
        'Check-Tray Qty',
        'Check-Tray Obs. Time',
        'Feeding Remarks',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
      ];
    case 'medication_details':
      return [
        ...base,
        'Treatment Type',
        'Category',
        'Product Name',
        'Dosage',
        'Disease / Target',
        'Medication Remarks',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
      ];
    case 'disease':
      return [
        ...base,
        'Diseases Identified',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
      ];
    case 'partial_harvest':
      return [
        ...base,
        'Harvest #',
        'Harvest Date',
        'DOC',
        'Count',
        'ABW (g)',
        'Quantity (kg)',
        'Biomass (kg)',
        'Harvest Remarks',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
      ];
    case 'final_harvest':
      return [
        ...base,
        'Harvest Date',
        'DOC',
        'Count',
        'ABW (g)',
        'Quantity (kg)',
        'Biomass (kg)',
        'Total Feed (kg)',
        'FCR',
        'Survival %',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
      ];
    case 'harvest_details':
      return [
        ...base,
        'Harvest Type',
        'Harvest #',
        'Harvest Date',
        'DOC',
        'Count',
        'ABW (g)',
        'Quantity (kg)',
        'Biomass (kg)',
        'Total Feed (kg)',
        'FCR',
        'Survival %',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
      ];
    case 'all':
      return [
        ...base,
        'DOC',
        'Salinity (ppt)',
        'pH',
        'Alkalinity (ppm)',
        'Hardness (ppm)',
        'Ammonia (ppm)',
        'Nitrite (ppm)',
        'DO (ppm)',
        'Water Colour',
        'ABW (g)',
        'Daily Feed (kg)',
        'Cumulative Feed (kg)',
        'Total Biomass (kg)',
        'FCR',
        'Medications',
        'Diseases Identified',
        'Partial Harvests',
        'Final Harvest',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
      ];
    default:
      return [
        ...base,
        'Meeting Type',
        'Meeting Highlights',
        'Visit Outcome',
        'Next Action',
        'Remarks',
      ];
  }
};

const getRowsForVisit = (v, meetingType) => {
  const base = [
    fmtDate(v.visit_date),
    v.visit_time ? String(v.visit_time).slice(0, 5) : '',
    v.company_name || '',
    v.tank_number || '',
    v.salesperson || '',
  ];
  const wq = safeParse(v.water_quality) || {};
  const fd = safeParse(v.feeding_details) || {};
  const meds = Array.isArray(safeParse(v.medication_details)) ? safeParse(v.medication_details) : [];
  const dd = safeParse(v.disease_details);
  const hd = safeParse(v.harvest_details) || {};
  const partials = Array.isArray(hd.partial_harvests) ? hd.partial_harvests : [];
  const fh = hd.final_harvest || null;
  const derived = hd.derived || {};

  const diseaseList = Array.isArray(dd?.diseases)
    ? dd.diseases.join(', ')
    : Array.isArray(dd)
      ? dd.join(', ')
      : '';

  switch (meetingType) {
    case 'water_quality':
      return [[
        ...base,
        wq.date || '',
        wq.doc ?? '',
        wq.salinity ?? '',
        wq.ph ?? '',
        wq.alkalinity ?? '',
        wq.hardness ?? '',
        wq.ammonia ?? '',
        wq.nitrite ?? '',
        wq.dissolved_oxygen ?? '',
        wq.potassium ?? '',
        wq.hydrogen_sulphide ?? '',
        wq.chlorine ?? '',
        wq.iron ?? '',
        wq.water_colour || '',
        v.meeting_highlights || '',
        v.visit_outcome || '',
        v.next_action || '',
      ]];
    case 'feeding_details':
      return [[
        ...base,
        fd.doc ?? '',
        fd.date || '',
        fd.seed_quantity ?? '',
        fd.abw ?? '',
        fd.daily_feed_quantity ?? '',
        fd.cumulative_feed ?? '',
        fd.total_biomass ?? '',
        fd.fcr ?? '',
        fd.check_tray_feed_quantity || '',
        fd.check_tray_observation_time || '',
        fd.remarks || '',
        v.meeting_highlights || '',
        v.visit_outcome || '',
        v.next_action || '',
      ]];
    case 'medication_details':
      if (meds.length === 0) {
        return [[...base, '', '', '', '', '', '', v.meeting_highlights || '', v.visit_outcome || '', v.next_action || '']];
      }
      return meds.map((m) => [
        ...base,
        m.treatment_type || '',
        m.category ? String(m.category).replace(/_/g, ' ') : '',
        m.product_name || '',
        m.dosage || '',
        m.disease_identification || '',
        m.remarks || '',
        v.meeting_highlights || '',
        v.visit_outcome || '',
        v.next_action || '',
      ]);
    case 'disease':
      return [[
        ...base,
        diseaseList,
        v.meeting_highlights || '',
        v.visit_outcome || '',
        v.next_action || '',
      ]];
    case 'partial_harvest':
      if (partials.length === 0) {
        return [[...base, '', '', '', '', '', '', '', '', v.meeting_highlights || '', v.visit_outcome || '', v.next_action || '']];
      }
      return partials.map((p, idx) => [
        ...base,
        p.harvest_no || idx + 1,
        p.date || '',
        p.doc ?? '',
        p.count ?? '',
        p.abw ?? '',
        p.harvested_quantity ?? '',
        p.harvested_biomass ?? '',
        p.remarks || '',
        v.meeting_highlights || '',
        v.visit_outcome || '',
        v.next_action || '',
      ]);
    case 'final_harvest':
      return [[
        ...base,
        fh?.date || '',
        fh?.doc ?? '',
        fh?.count ?? '',
        fh?.abw ?? '',
        fh?.harvested_quantity ?? '',
        fh?.harvested_biomass ?? '',
        fh?.total_feed ?? derived?.total_feed ?? '',
        fh?.fcr ?? derived?.fcr ?? '',
        fh?.survival_rate ?? derived?.survival ?? derived?.survival_percentage ?? '',
        v.meeting_highlights || '',
        v.visit_outcome || '',
        v.next_action || '',
      ]];
    case 'harvest_details': {
      const out = [];
      partials.forEach((p, idx) => {
        out.push([
          ...base,
          'Partial Harvest',
          p.harvest_no || idx + 1,
          p.date || '',
          p.doc ?? '',
          p.count ?? '',
          p.abw ?? '',
          p.harvested_quantity ?? '',
          p.harvested_biomass ?? '',
          '',
          '',
          '',
          v.meeting_highlights || '',
          v.visit_outcome || '',
          v.next_action || '',
        ]);
      });
      if (fh && Object.values(fh).some((x) => x !== null && x !== undefined && String(x).trim() !== '')) {
        out.push([
          ...base,
          'Final Harvest',
          'Final',
          fh.date || '',
          fh.doc ?? '',
          fh.count ?? '',
          fh.abw ?? '',
          fh.harvested_quantity ?? '',
          fh.harvested_biomass ?? '',
          fh.total_feed ?? derived?.total_feed ?? '',
          fh.fcr ?? derived?.fcr ?? '',
          fh.survival_rate ?? derived?.survival ?? derived?.survival_percentage ?? '',
          v.meeting_highlights || '',
          v.visit_outcome || '',
          v.next_action || '',
        ]);
      }
      if (out.length === 0) {
        out.push([...base, '', '', '', '', '', '', '', '', '', '', '', v.meeting_highlights || '', v.visit_outcome || '', v.next_action || '']);
      }
      return out;
    }
    case 'all': {
      const medSummary = meds
        .map((m) => [m.product_name, m.dosage].filter(Boolean).join(' '))
        .filter(Boolean)
        .join('; ');
      const partialSummary = partials
        .map((p, i) => `#${p.harvest_no || i + 1}: ${p.harvested_quantity || p.harvested_biomass || 0}kg @ ${p.count || '-'} cnt`)
        .join('; ');
      const finalSummary = fh && Object.values(fh).some((x) => x !== null && x !== undefined && String(x).trim() !== '')
        ? `${fh.harvested_quantity || fh.harvested_biomass || 0}kg @ ${fh.count || '-'} cnt`
        : '';
      return [[
        ...base,
        wq.doc ?? fd.doc ?? fh?.doc ?? '',
        wq.salinity ?? '',
        wq.ph ?? '',
        wq.alkalinity ?? '',
        wq.hardness ?? '',
        wq.ammonia ?? '',
        wq.nitrite ?? '',
        wq.dissolved_oxygen ?? '',
        wq.water_colour || '',
        fd.abw ?? fh?.abw ?? '',
        fd.daily_feed_quantity ?? '',
        fd.cumulative_feed ?? fh?.total_feed ?? '',
        fd.total_biomass ?? derived?.total_biomass ?? '',
        fd.fcr ?? fh?.fcr ?? derived?.fcr ?? '',
        medSummary,
        diseaseList,
        partialSummary,
        finalSummary,
        v.meeting_highlights || '',
        v.visit_outcome || '',
        v.next_action || '',
      ]];
    }
    default:
      return [[
        ...base,
        MEETING_TYPE_LABELS[v.meeting_type] || v.meeting_type || '',
        v.meeting_highlights || '',
        v.visit_outcome || '',
        v.next_action || '',
        v.remarks || '',
      ]];
  }
};

const getHasDiseaseCol = async () => {
  try {
    const [cols] = await sequelize.query(
      `SELECT COLUMN_NAME FROM information_schema.columns
       WHERE TABLE_NAME = 'visits' AND TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'disease_details'`
    );
    return cols.length > 0;
  } catch {
    return false;
  }
};

const buildVisitTypeWorksheet = async (wb, where, replacements, meetingType) => {
  const hasDisease = await getHasDiseaseCol();
  const diseaseSelect = hasDisease ? 'v.disease_details,' : 'NULL as disease_details,';

  const [visits] = await sequelize.query(
    `SELECT v.visit_date, v.visit_time, sp.full_name as salesperson, c.company_name, c.city,
            v.tank_number, v.meeting_type, v.meeting_highlights, v.visit_outcome, v.next_action, v.remarks,
            v.water_quality, v.feeding_details, v.medication_details, v.harvest_details, ${diseaseSelect}
            v.approval_status
     FROM visits v
     LEFT JOIN clients c ON v.client_id = c.id
     LEFT JOIN users sp ON v.salesperson_id = sp.id
     WHERE ${where}
     ORDER BY v.visit_date DESC, v.id DESC`,
    { replacements }
  );

  const label = MEETING_TYPE_LABELS[meetingType] || (meetingType ? String(meetingType).replace(/_/g, ' ') : 'Visit Logs');
  const sheetName = label.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Visits';
  const ws = wb.addWorksheet(sheetName);

  const headers = getColumnDefs(meetingType);
  const lastCol = colLetter(headers.length);

  // Main heading banner (A1:<lastCol>2) with deep navy background & white bold text
  ws.mergeCells(`A1:${lastCol}2`);
  const titleCell = ws.getCell('A1');
  titleCell.value = label.toUpperCase();
  titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A8A' },
  };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 22;
  ws.getRow(2).height = 22;

  // Column header row (Row 3) with yellow background (#FFFF00)
  const headerRow = ws.getRow(3);
  headerRow.values = headers;
  headerRow.height = 26;
  for (let col = 1; col <= headers.length; col++) {
    const cell = headerRow.getCell(col);
    cell.font = { bold: true, color: { argb: 'FF000000' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFFFF00' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  }

  // Data rows starting at Row 4 (uniform row height)
  visits.forEach((v) => {
    const rows = getRowsForVisit(v, meetingType);
    rows.forEach((vals) => {
      const r = ws.addRow(vals);
      r.height = 22;
      for (let col = 1; col <= headers.length; col++) {
        r.getCell(col).border = THIN_BORDER;
        r.getCell(col).alignment = { horizontal: 'center', vertical: 'middle', wrapText: false };
      }
    });
  });

  // Auto-fit column widths to longest header or cell value so text fits on a single line
  headers.forEach((h, idx) => {
    let maxLen = h.length;
    ws.getColumn(idx + 1).eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber >= 4 && cell.value !== null && cell.value !== undefined) {
        maxLen = Math.max(maxLen, String(cell.value).replace(/\r?\n/g, ' ').length);
      }
    });
    ws.getColumn(idx + 1).width = Math.max(maxLen + 5, 14);
  });

  const filename = `${(meetingType || 'visits').replace(/_/g, '-')}-visits.xlsx`;
  return { ws, filename };
};

module.exports = {
  buildVisitTypeWorksheet,
  MEETING_TYPE_LABELS,
};
