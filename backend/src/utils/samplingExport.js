const sequelize = require('../config/database');

const SAMPLING_HEADERS = [
  'Sr. No',
  'ASM/RM',
  'Farmer Name ',
  'Mobile No',
  'District',
  'Village',
  'Brand Name',
  'water Source',
  'Salinity',
  'Pond. No',
  'Pond Area (Acres)',
  'No. of Seed Stocked (Laksh)',
  'Stocking density (Pcs/sqm)',
  'Date of Stocking ',
  'Previous Sampling Date',
  'Present Sampling Date',
  'Duration between samplings (days)',
  'Previous ABW (g)',
  'Present ABW (g)',
  'Growth Increment (g)',
  'ADG for the Daily (g)',
  'Count',
  'DOC',
  'Cumulative Feed Consumption',
  'Cumulative Feed as per chart',
  'Estimated Survival %',
  'Estimated Survival Nos',
  'Estimated Biomass (Kg)',
  'Estimated FCR',
  'Remarks',
];

// 1-indexed column indices matching the Excel template fills
const GREEN_HEADER_COLS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 18, 19, 24, 25, 30]);
const YELLOW_COLS = new Set([13, 17, 20, 21, 22, 23, 26, 27, 28, 29]);

const safeParseJson = (val) => {
  if (!val) return null;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return null;
  }
};

const toNumOrNull = (val) => {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = parseFloat(val);
  return Number.isFinite(n) ? n : null;
};

const toDateStr = (val) => {
  if (!val) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(val).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const toExcelDate = (val) => {
  const s = toDateStr(val);
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(Date.UTC(y, m - 1, d));
};

const diffDaysUtc = (later, earlier) => {
  if (!later || !earlier) return 0;
  return Math.round((later.getTime() - earlier.getTime()) / (1000 * 60 * 60 * 24));
};

const getPondKey = (row) => {
  const pondId = row.pond_id || row.tank_id;
  if (pondId) return `id:${pondId}`;
  const tankNum = String(row.tank_number || row.pond_name || '').trim().toLowerCase();
  return `client:${row.client_id}:tank:${tankNum}`;
};

const getHasSamplingDetailsCol = async () => {
  try {
    const [cols] = await sequelize.query(
      `SELECT COLUMN_NAME FROM information_schema.columns
       WHERE TABLE_NAME = 'visits' AND TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'sampling_details'`
    );
    return cols.length > 0;
  } catch {
    return false;
  }
};

/**
 * Adds a formatted 'Sampling Data' worksheet matching the provided Excel template
 * and retrieves Previous Sampling Date / Previous ABW (g) from prior sampling entries
 * for the same farmer & tank.
 */
const buildSamplingDataWorksheet = async (wb, baseWhere, replacements, options = {}) => {
  const { onlySamplingVisits = false } = options;
  const hasSamplingCol = await getHasSamplingDetailsCol();
  const samplingSelect = hasSamplingCol ? 'v.sampling_details,' : 'NULL as sampling_details,';

  let samplingFilter = '';
  if (onlySamplingVisits) {
    samplingFilter = hasSamplingCol
      ? " AND (v.meeting_type = 'sampling_data' OR (v.sampling_details IS NOT NULL AND v.sampling_details != '' AND v.sampling_details != 'null' AND v.sampling_details != '{}'))"
      : " AND v.meeting_type = 'sampling_data'";
  }

  const [rows] = await sequelize.query(
    `SELECT v.id, v.client_id, v.tank_id, v.visit_date, v.meeting_type, v.tank_number,
            v.water_quality, v.feeding_details, ${samplingSelect} v.remarks as visit_remarks,
            c.company_name, c.contact_person, c.mobile as farmer_mobile, c.district, c.village,
            sp.full_name as salesperson_name,
            COALESCE(pm.full_name, cm.full_name, sm.full_name) as manager_name,
            p.id as pond_id, p.pond_name, p.area_acres, p.area as pond_area, p.water_source, p.water_type,
            p.salinity as pond_salinity, p.seed_date, p.stocking_quantity_lakhs, p.feed_type, p.dealer_name,
            p.doc as pond_doc, p.abw as pond_abw, p.fcr as pond_fcr
     FROM visits v
     JOIN clients c ON v.client_id = c.id
     JOIN users sp ON v.salesperson_id = sp.id
     LEFT JOIN ponds p ON (v.tank_id = p.id OR (v.client_id = p.client_id AND v.tank_number = p.tank_number))
     LEFT JOIN users pm ON pm.id = p.assigned_manager_id AND pm.status = 'active' AND pm.deleted_at IS NULL
     LEFT JOIN users cm ON cm.id = c.assigned_manager_id AND cm.status = 'active' AND cm.deleted_at IS NULL
     LEFT JOIN users sm ON sm.id = sp.manager_id AND sm.status = 'active' AND sm.deleted_at IS NULL
     WHERE ${baseWhere}${samplingFilter}
     ORDER BY v.visit_date ASC, v.id ASC`,
    { replacements }
  );

  // Build lookup of historical sampling entries for the same client(s)
  // so even date-filtered exports can retrieve Previous Sampling Date & Previous ABW (g)
  const clientIds = Array.from(new Set(rows.map(r => r.client_id).filter(Boolean)));
  const historyByPond = new Map();

  if (clientIds.length > 0) {
    const placeholders = clientIds.map(() => '?').join(',');
    const histSamplingFilter = hasSamplingCol
      ? "(v.meeting_type = 'sampling_data' OR (v.sampling_details IS NOT NULL AND v.sampling_details != '' AND v.sampling_details != 'null' AND v.sampling_details != '{}'))"
      : "v.meeting_type = 'sampling_data'";

    const [histRows] = await sequelize.query(
      `SELECT v.id, v.client_id, v.tank_id, v.tank_number, v.visit_date,
              v.feeding_details, ${samplingSelect}
              p.id as pond_id, p.pond_name
       FROM visits v
       LEFT JOIN ponds p ON (v.tank_id = p.id OR (v.client_id = p.client_id AND v.tank_number = p.tank_number))
       WHERE v.deleted_at IS NULL
         AND v.client_id IN (${placeholders})
         AND ${histSamplingFilter}
       ORDER BY v.visit_date ASC, v.id ASC`,
      { replacements: clientIds }
    );

    for (const h of histRows) {
      const key = getPondKey(h);
      const sd = safeParseJson(h.sampling_details);
      const fd = safeParseJson(h.feeding_details);
      const abw = toNumOrNull(sd?.present_abw ?? sd?.abw ?? fd?.abw);
      if (!historyByPond.has(key)) historyByPond.set(key, []);
      historyByPond.get(key).push({
        id: h.id,
        visit_date: toDateStr(h.visit_date),
        abw,
      });
    }
  }

  const ws = wb.addWorksheet('Sampling Data');
  const headerRow = ws.addRow(SAMPLING_HEADERS);
  headerRow.font = { bold: true };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  headerRow.height = 28;

  // Apply exact template fills to header row
  for (let col = 1; col <= SAMPLING_HEADERS.length; col++) {
    const cell = headerRow.getCell(col);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: YELLOW_COLS.has(col) ? 'FFFFFF00' : (GREEN_HEADER_COLS.has(col) ? 'FF00B050' : 'FF00B050') },
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
      bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
      left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
      right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
    };
  }

  const lastSeenByPond = new Map();
  let srNo = 1;

  for (const sv of rows) {
    const wq = safeParseJson(sv.water_quality);
    const fd = safeParseJson(sv.feeding_details);
    const sd = safeParseJson(sv.sampling_details);

    const pondKey = getPondKey(sv);
    const curDateStr = toDateStr(sv.visit_date);

    // Find immediately preceding sampling entry from full pond history
    let prevEntry = null;
    const pondHist = historyByPond.get(pondKey) || [];
    for (const h of pondHist) {
      if (h.id === sv.id) break;
      if (!curDateStr || !h.visit_date || h.visit_date < curDateStr || (h.visit_date === curDateStr && h.id < sv.id)) {
        prevEntry = h;
      }
    }
    if (!prevEntry && lastSeenByPond.has(pondKey)) {
      prevEntry = lastSeenByPond.get(pondKey);
    }

    const areaAcres = toNumOrNull(sv.area_acres ?? sv.pond_area);
    let seedStocked = null;
    if (sv.stocking_quantity_lakhs !== null && sv.stocking_quantity_lakhs !== undefined && String(sv.stocking_quantity_lakhs).trim() !== '') {
      const rawQty = parseFloat(sv.stocking_quantity_lakhs);
      if (Number.isFinite(rawQty) && rawQty > 0) {
        seedStocked = rawQty < 1000 ? Math.round(rawQty * 100000) : Math.round(rawQty);
      }
    }

    const stockingDate = toExcelDate(sv.seed_date);
    const prevSamplingDate = toExcelDate(sd?.previous_sampling_date)
      || (prevEntry?.visit_date ? toExcelDate(prevEntry.visit_date) : stockingDate);
    const presentSamplingDate = toExcelDate(curDateStr);

    const manualPrevAbw = toNumOrNull(sd?.previous_abw);
    const prevAbw = manualPrevAbw !== null
      ? manualPrevAbw
      : (prevEntry ? toNumOrNull(prevEntry.abw) : 0);
    const presentAbw = toNumOrNull(sd?.present_abw ?? sd?.abw ?? fd?.abw ?? sv.pond_abw);
    const enteredCount = toNumOrNull(sd?.count);
    const enteredDoc = toNumOrNull(sd?.doc ?? fd?.doc ?? sv.pond_doc);
    const cumFeedConsumption = toNumOrNull(
      sd?.cumulative_feed_consumption ?? sd?.feed_consumption ?? fd?.cumulative_feed ?? fd?.total_feed ?? fd?.daily_feed_quantity
    );
    const cumFeedChart = toNumOrNull(sd?.cumulative_feed_chart ?? sd?.cumulative_feed_as_per_chart);
    const remarks = (sd?.remarks && String(sd.remarks).trim()) || sv.visit_remarks || '';

    const excelRowIdx = srNo + 1;

    // Pre-compute cached formula results so both Excel and readers show exact numbers
    const densityVal = (seedStocked && areaAcres && areaAcres > 0)
      ? Math.round(seedStocked / (areaAcres * 4047))
      : 0;
    const durationVal = (presentSamplingDate && prevSamplingDate)
      ? Math.max(0, diffDaysUtc(presentSamplingDate, prevSamplingDate))
      : 0;
    const growthIncVal = (presentAbw !== null && prevAbw !== null)
      ? Number((presentAbw - prevAbw).toFixed(2))
      : 0;
    const adgVal = (durationVal > 0 && growthIncVal !== 0)
      ? Number((growthIncVal / durationVal).toFixed(2))
      : 0;
    const countVal = enteredCount !== null
      ? enteredCount
      : (presentAbw && presentAbw > 0 ? Math.round(1000 / presentAbw) : 0);
    const docVal = enteredDoc !== null
      ? enteredDoc
      : (presentSamplingDate && stockingDate ? Math.max(0, diffDaysUtc(presentSamplingDate, stockingDate)) : 0);
    const survivalPctVal = (cumFeedConsumption !== null && cumFeedChart && cumFeedChart > 0)
      ? Math.round((cumFeedConsumption / cumFeedChart) * 100)
      : 0;
    const survivalNosVal = (seedStocked && survivalPctVal > 0)
      ? Math.round(seedStocked * (survivalPctVal / 100))
      : 0;
    const biomassKgVal = (survivalNosVal > 0 && presentAbw && presentAbw > 0)
      ? Number(((survivalNosVal * presentAbw) / 1000).toFixed(2))
      : 0;
    const fcrVal = (cumFeedConsumption !== null && biomassKgVal > 0)
      ? Number((cumFeedConsumption / biomassKgVal).toFixed(2))
      : 0;

    const row = ws.addRow([
      srNo,
      sv.manager_name || sv.salesperson_name || '',
      sv.company_name || sv.contact_person || '',
      sv.farmer_mobile || '',
      sv.district || '',
      sv.village || '',
      sv.feed_type || sv.dealer_name || '',
      sv.water_source || sv.water_type || '',
      wq?.salinity ?? sv.pond_salinity ?? '',
      sv.tank_number || sv.pond_name || '',
      areaAcres ?? '',
      seedStocked ?? '',
      { formula: `IFERROR((L${excelRowIdx}/(K${excelRowIdx}*4047)),0)`, result: densityVal },
      stockingDate || '',
      prevSamplingDate || '',
      presentSamplingDate || '',
      { formula: `IFERROR((P${excelRowIdx}-O${excelRowIdx}),0)`, result: durationVal },
      prevAbw ?? '',
      presentAbw ?? '',
      { formula: `IFERROR((S${excelRowIdx}-R${excelRowIdx}),0)`, result: growthIncVal },
      { formula: `IFERROR((T${excelRowIdx}/Q${excelRowIdx}),0)`, result: adgVal },
      enteredCount !== null
        ? enteredCount
        : { formula: `IFERROR((1000/S${excelRowIdx}),0)`, result: countVal },
      enteredDoc !== null
        ? enteredDoc
        : { formula: `IFERROR((P${excelRowIdx}-N${excelRowIdx}),0)`, result: docVal },
      cumFeedConsumption ?? '',
      cumFeedChart ?? '',
      { formula: `IFERROR(((X${excelRowIdx}/Y${excelRowIdx})*100),0)`, result: survivalPctVal },
      { formula: `IFERROR((L${excelRowIdx}*Z${excelRowIdx}%),0)`, result: survivalNosVal },
      { formula: `IFERROR((AA${excelRowIdx}*S${excelRowIdx}/1000),0)`, result: biomassKgVal },
      { formula: `IFERROR((X${excelRowIdx}/AB${excelRowIdx}),0)`, result: fcrVal },
      remarks,
    ]);

    // Date formats for N, O, P
    if (stockingDate) row.getCell(14).numFmt = 'dd-mm-yyyy';
    if (prevSamplingDate) row.getCell(15).numFmt = 'dd-mm-yyyy';
    if (presentSamplingDate) row.getCell(16).numFmt = 'dd-mm-yyyy';

    // Exact number formats matching the Excel template
    row.getCell(13).numFmt = '0';
    row.getCell(21).numFmt = '0.00';
    row.getCell(22).numFmt = '0';
    row.getCell(23).numFmt = '0';
    row.getCell(26).numFmt = '0';
    row.getCell(27).numFmt = '0';
    row.getCell(28).numFmt = '0.00';
    row.getCell(29).numFmt = '0.00';

    // Uniform row height & center-align all cells without wrapping so rows stay equal size
    row.height = 22;
    for (let colIdx = 1; colIdx <= SAMPLING_HEADERS.length; colIdx++) {
      const cell = row.getCell(colIdx);
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: false };
      if (YELLOW_COLS.has(colIdx)) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFFF00' },
        };
      }
    }

    // Update rolling previous entry fallback for this pond
    if (presentAbw !== null || curDateStr) {
      lastSeenByPond.set(pondKey, {
        id: sv.id,
        visit_date: curDateStr,
        abw: presentAbw,
      });
    }

    srNo++;
  }

  // Auto-fit column widths to longest header or data value so text stays on one line
  ws.columns.forEach((column, idx) => {
    let maxLen = SAMPLING_HEADERS[idx]?.length || 10;
    column.eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber >= 2 && cell.value !== null && cell.value !== undefined) {
        const val = typeof cell.value === 'object' && cell.value.result !== undefined
          ? cell.value.result
          : cell.value instanceof Date
            ? '00-00-0000'
            : cell.value;
        maxLen = Math.max(maxLen, String(val).replace(/\r?\n/g, ' ').length);
      }
    });
    column.width = Math.max(maxLen + 5, 14);
  });

  return ws;
};

module.exports = {
  SAMPLING_HEADERS,
  buildSamplingDataWorksheet,
};
