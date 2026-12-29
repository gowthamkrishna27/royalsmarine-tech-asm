const sequelize = require('../config/database');

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
};

const HARVEST_HEADERS = [
  'S. No',
  'ASM/RM',
  'Farmer Name and Details',
  'Mobile No',
  'District',
  'Village',
  'Brand Name',
  'Water Source',
  'Salinity',
  'Pond\n No. ',
  'Pond Area (Acres)',
  'Date of Stocking ',
  'No. of Seed Stocked (Laksh)',
  'Stocking density (Pcs/sqm)',
  'Date of Partial Harvest',
  'DOC at Partial Harvest',
  'Count of Partial Harvest',
  'Quantity  of Partial Harvest (Kgs)',
  'Partial Harvestd Seed',
  'Date of Final Harvest ',
  'DOC at Final Harvest',
  'Count Final  Harvest',
  'Quantity at Final Harvest (Kgs)',
  'Final Harvestd Seed',
  'Total Quantity Harvested (Kgs)',
  'Cumulative Feed Consumption (Kgs)',
  ' FCR',
  'Total No. Harvested',
  'Survival (%)',
  'Soil Type',
  'Remarks',
];

const GREEN_HEADER_COLS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 20, 22, 23, 26]);
const DARK_GREEN_HEADER_COLS = new Set([15, 17, 18, 30, 31]);
const YELLOW_COLS = new Set([14, 16, 19, 21, 24, 25, 27, 28, 29]);

const toExcelDate = (val) => {
  if (!val) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return new Date(Date.UTC(val.getFullYear(), val.getMonth(), val.getDate()));
  }
  const str = String(val).trim().slice(0, 10);
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  }
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
};

const diffDaysUtc = (later, earlier) => {
  if (!later || !earlier) return 0;
  return Math.max(0, Math.round((later.getTime() - earlier.getTime()) / (1000 * 60 * 60 * 24)));
};

const safeParseJson = (val) => {
  if (!val) return null;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return null;
  }
};

/**
 * Adds a formatted 'Harvest Data' worksheet matching the provided Excel template
 * (merged title & group headers, color coding, borders, date formats, and live Excel formulas).
 */
const buildHarvestDataWorksheet = async (wb, baseWhere, replacements) => {
  const ws = wb.addWorksheet('Harvest Data');

  // Row 1 & Row 2: Merged title banner M1:Y2
  ws.addRow(new Array(31).fill(''));
  ws.addRow(new Array(31).fill(''));
  ws.mergeCells('M1:Y2');
  const titleCell = ws.getCell('M1');
  titleCell.value = 'Harvesting Data Sheet';
  titleCell.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE36B09' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 22;
  ws.getRow(2).height = 22;

  // Row 3: Group headers O3:S3, T3:X3, Y3:AC3
  ws.addRow(new Array(31).fill(''));
  ws.mergeCells('O3:S3');
  const partialGroup = ws.getCell('O3');
  partialGroup.value = 'Partial Harvest';
  partialGroup.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  partialGroup.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4685D2' } };
  partialGroup.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('T3:X3');
  const finalGroup = ws.getCell('T3');
  finalGroup.value = 'Final Harvest';
  finalGroup.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  finalGroup.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF963734' } };
  finalGroup.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('Y3:AC3');
  const totalGroup = ws.getCell('Y3');
  totalGroup.value = 'Total Material';
  totalGroup.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  totalGroup.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF262626' } };
  totalGroup.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(3).height = 22;

  for (let c = 15; c <= 29; c += 1) {
    ws.getCell(3, c).border = THIN_BORDER;
  }

  // Row 4: Column headers A4:AE4
  const headerRow = ws.addRow(HARVEST_HEADERS);
  headerRow.height = 42;
  for (let c = 1; c <= HARVEST_HEADERS.length; c += 1) {
    const cell = headerRow.getCell(c);
    cell.font = { bold: true, size: 10, color: { argb: 'FF000000' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;

    if (YELLOW_COLS.has(c)) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
    } else if (DARK_GREEN_HEADER_COLS.has(c)) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00B050' } };
    } else if (GREEN_HEADER_COLS.has(c)) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00DA63' } };
    }
  }

  // Query harvest visits matching filters
  const [rows] = await sequelize.query(
    `SELECT v.id as visit_id, v.visit_date, v.tank_number, v.tank_id, v.harvest_details,
            v.feeding_details, v.water_quality, v.remarks as visit_remarks,
            c.id as client_id, c.company_name, c.contact_person, c.mobile as farmer_mobile,
            c.district, c.village, c.area as farmer_area,
            sp.id as salesperson_id, sp.full_name as salesperson_name,
            COALESCE(pm.id, cm.id, sm.id) as manager_id,
            COALESCE(pm.full_name, cm.full_name, sm.full_name) as manager_name,
            p.id as pond_id, p.pond_name, p.area_acres, p.area as pond_area,
            p.location as pond_location,
            p.water_source, p.water_type, p.salinity as pond_salinity, p.soil_type,
            p.seed_date, p.stocking_quantity_lakhs, p.feed_type, p.dealer_name,
            p.fcr as pond_fcr, p.remarks as pond_remarks
     FROM visits v
     JOIN clients c ON v.client_id = c.id
     JOIN users sp ON v.salesperson_id = sp.id
     LEFT JOIN ponds p ON (v.tank_id = p.id OR (v.client_id = p.client_id AND v.tank_number = p.tank_number))
     LEFT JOIN users pm ON pm.id = p.assigned_manager_id AND pm.status = 'active' AND pm.deleted_at IS NULL
     LEFT JOIN users cm ON cm.id = c.assigned_manager_id AND cm.status = 'active' AND cm.deleted_at IS NULL
     LEFT JOIN users sm ON sm.id = sp.manager_id AND sm.status = 'active' AND sm.deleted_at IS NULL
     WHERE ${baseWhere}
       AND v.harvest_details IS NOT NULL
       AND v.harvest_details != ''
       AND v.harvest_details != '{}'
       AND v.harvest_details != 'null'
     ORDER BY v.visit_date DESC, v.id DESC`,
    { replacements }
  );

  // Group visits by unique pond/tank per client so partial & final harvest sit on one row
  const pondMap = new Map();
  for (const r of rows) {
    const pondKey = `${r.client_id}_${r.pond_id || r.tank_number || r.visit_id}`;
    if (!pondMap.has(pondKey)) {
      pondMap.set(pondKey, { rep: r, visits: [] });
    }
    pondMap.get(pondKey).visits.push(r);
  }

  let serialNo = 1;
  for (const [, item] of pondMap.entries()) {
    const r = item.rep;
    let partialHarvest = null;
    let finalHarvest = null;

    for (const v of item.visits) {
      const hd = safeParseJson(v.harvest_details);
      if (hd && typeof hd === 'object') {
        if (!finalHarvest && hd.final_harvest && typeof hd.final_harvest === 'object') {
          const hasFinal = Object.values(hd.final_harvest).some(
            (val) => val !== null && val !== undefined && val !== ''
          );
          if (hasFinal) {
            finalHarvest = {
              ...hd.final_harvest,
              date: hd.final_harvest.date || v.visit_date,
              derived: hd.derived || {},
            };
          }
        }
        if (!partialHarvest) {
          const partials = Array.isArray(hd.partial_harvests)
            ? hd.partial_harvests
            : (hd.partial_harvest ? [hd.partial_harvest] : []);
          if (partials.length > 0) {
            partialHarvest = { ...partials[0], date: partials[0].date || v.visit_date };
          }
        }
      }
    }

    const excelRowIdx = 4 + serialNo;

    // Pond & stocking calculations
    const areaAcres = parseFloat(r.area_acres || r.pond_area || 0) || 0;
    let seedStocked = 0;
    if (r.stocking_quantity_lakhs !== null && r.stocking_quantity_lakhs !== undefined && String(r.stocking_quantity_lakhs).trim() !== '') {
      const rawQty = parseFloat(r.stocking_quantity_lakhs);
      if (Number.isFinite(rawQty) && rawQty > 0) {
        seedStocked = rawQty < 1000 ? Math.round(rawQty * 100000) : Math.round(rawQty);
      }
    }
    const densityVal = seedStocked > 0 && areaAcres > 0 ? Math.round(seedStocked / (areaAcres * 4000)) : 0;
    const stockingDate = toExcelDate(r.seed_date);

    // Partial harvest values
    const partialDate = toExcelDate(partialHarvest?.date);
    const partialDocVal = partialDate && stockingDate
      ? diffDaysUtc(partialDate, stockingDate)
      : (parseFloat(partialHarvest?.doc) || 0);
    const partialCount = parseFloat(partialHarvest?.count) || 0;
    const partialQty = parseFloat(partialHarvest?.harvested_quantity || partialHarvest?.harvested_biomass || partialHarvest?.biomass || 0) || 0;
    const partialSeedVal = partialQty > 0 && partialCount > 0 ? Math.round(partialQty * partialCount) : 0;

    // Final harvest values
    const finalDate = toExcelDate(finalHarvest?.date);
    const finalDocVal = finalDate && stockingDate
      ? diffDaysUtc(finalDate, stockingDate)
      : (parseFloat(finalHarvest?.doc) || 0);
    const finalCount = parseFloat(finalHarvest?.count) || 0;
    const finalQty = parseFloat(finalHarvest?.harvested_quantity || finalHarvest?.total_biomass || finalHarvest?.harvested_biomass || 0) || 0;
    const finalSeedVal = finalQty > 0 && finalCount > 0 ? Math.round(finalQty * finalCount) : 0;

    // Total material values
    const totalQtyVal = partialQty + finalQty;
    const cumFeedVal = parseFloat(
      finalHarvest?.derived?.totalFeed ||
      finalHarvest?.derived?.total_feed ||
      finalHarvest?.total_feed ||
      0
    ) || 0;
    const rawFcr =
      finalHarvest?.fcr ??
      finalHarvest?.derived?.fcr ??
      r.pond_fcr ??
      '';
    const fcrEntry = (
      rawFcr !== '' &&
      rawFcr !== null &&
      rawFcr !== undefined &&
      String(rawFcr).trim() !== '—' &&
      Number.isFinite(parseFloat(rawFcr))
    )
      ? Number(parseFloat(rawFcr).toFixed(2))
      : '';
    const totalNoHarvestedVal = partialSeedVal + finalSeedVal;
    const rawSurvival =
      finalHarvest?.survival_rate ??
      finalHarvest?.survival ??
      finalHarvest?.derived?.survival_percentage ??
      finalHarvest?.derived?.survival ??
      '';
    const cleanedSurvival = rawSurvival !== '' && rawSurvival !== null && rawSurvival !== undefined
      ? String(rawSurvival).replace(/%/g, '').trim()
      : '';
    const survivalEntry = (
      cleanedSurvival !== '' &&
      cleanedSurvival !== '—' &&
      Number.isFinite(parseFloat(cleanedSurvival))
    )
      ? Number(parseFloat(cleanedSurvival).toFixed(2))
      : '';

    const soilType = r.soil_type || '';
    const remarks = finalHarvest?.remarks || partialHarvest?.remarks || r.visit_remarks || r.pond_remarks || '';

    const dataRow = ws.addRow([
      serialNo,
      r.manager_name || r.salesperson_name || '',
      r.company_name || r.contact_person || '',
      r.farmer_mobile || '',
      r.district || '',
      r.village || '',
      r.feed_type || r.dealer_name || '',
      r.water_source || r.water_type || '',
      r.pond_salinity ?? '',
      r.tank_number || r.pond_name || '',
      areaAcres || '',
      stockingDate || '',
      seedStocked || '',
      { formula: `IFERROR(M${excelRowIdx}/(4000*K${excelRowIdx}),0)`, result: densityVal },
      partialDate || '',
      { formula: `IFERROR((O${excelRowIdx}-L${excelRowIdx}),0)`, result: partialDocVal },
      partialCount || '',
      partialQty || '',
      { formula: `IFERROR((Q${excelRowIdx}*R${excelRowIdx}),0)`, result: partialSeedVal },
      finalDate || '',
      { formula: `IFERROR((T${excelRowIdx}-L${excelRowIdx}),0)`, result: finalDocVal },
      finalCount || '',
      finalQty || '',
      { formula: `IFERROR((W${excelRowIdx}*V${excelRowIdx}),0)`, result: finalSeedVal },
      { formula: `IFERROR((R${excelRowIdx}+W${excelRowIdx}),0)`, result: totalQtyVal },
      cumFeedVal || '',
      fcrEntry,
      { formula: `IFERROR((X${excelRowIdx}+S${excelRowIdx}),0)`, result: totalNoHarvestedVal },
      survivalEntry,
      soilType,
      remarks,
    ]);

    // Number & date formats matching template
    if (stockingDate) dataRow.getCell(12).numFmt = 'm/d/yyyy';
    if (partialDate) dataRow.getCell(15).numFmt = 'm/d/yyyy';
    if (finalDate) dataRow.getCell(20).numFmt = 'm/d/yyyy';
    dataRow.getCell(14).numFmt = '0';
    dataRow.getCell(16).numFmt = '0';
    dataRow.getCell(19).numFmt = '0';
    dataRow.getCell(21).numFmt = '0';
    dataRow.getCell(24).numFmt = '0';
    dataRow.getCell(25).numFmt = '0.00';
    dataRow.getCell(27).numFmt = '0.00';
    dataRow.getCell(28).numFmt = '0';
    dataRow.getCell(29).numFmt = '0.##';

    // Borders & yellow formula column fills
    for (let c = 1; c <= HARVEST_HEADERS.length; c += 1) {
      const cell = dataRow.getCell(c);
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: c === 3 || c === 31 ? 'left' : 'center' };
      if (YELLOW_COLS.has(c)) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
      }
    }

    serialNo += 1;
  }

  // Column widths
  const widths = [
    8, 18, 26, 14, 15, 15, 14, 16, 10, 10,
    14, 14, 16, 16, 15, 14, 14, 16, 15, 15,
    14, 14, 16, 15, 16, 18, 10, 15, 12, 12, 22,
  ];
  widths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  ws.views = [{ state: 'frozen', ySplit: 4 }];
  return ws;
};

module.exports = { buildHarvestDataWorksheet };
