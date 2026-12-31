const sequelize = require('../config/database');

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
};

const BASE_HEADERS = [
  'S. No',
  'ASM/RM',
  'Farmer Name and Details',
  'Mobile No',
  'District',
  'Village',
  'Brand Name',
  'Water Source',
  'Salinity',
  'Pond No.',
  'Cycle',
  'Pond Area (Acres)',
  'Date of Stocking',
  'No. of Seed Stocked (Laksh)',
  'Stocking density (Pcs/sqm)',
];

const PARTIAL_GROUP_COLORS = ['FF4685D2', 'FF2E75B6', 'FF1F4E79', 'FF3B82F6', 'FF2563EB'];

const colToLetter = (col) => {
  let num = col;
  let letter = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    num = Math.floor((num - 1) / 26);
  }
  return letter;
};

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
 * Adds a formatted 'Harvest Data' worksheet matching the provided Excel template.
 * Dynamically creates N "Partial Harvest" column groups (min 1) so all partial harvests
 * for a pond are shown alongside Final Harvest and combined Total Material formulas.
 */
const buildHarvestDataWorksheet = async (wb, baseWhere, replacements) => {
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
     ORDER BY v.visit_date ASC, v.id ASC`,
    { replacements }
  );

  // Group visits by unique pond/tank per client, then split chronologically into cycles
  // (each Final Harvest closes the current cycle; subsequent harvest visits start Cycle 2, etc.)
  const pondVisitsMap = new Map();
  for (const r of rows) {
    const pondKey = `${r.client_id}_${r.pond_id || r.tank_number || r.visit_id}`;
    if (!pondVisitsMap.has(pondKey)) {
      pondVisitsMap.set(pondKey, []);
    }
    pondVisitsMap.get(pondKey).push(r);
  }

  const cycleEntries = [];
  let maxPartials = 1;

  for (const [, pondVisits] of pondVisitsMap.entries()) {
    let cycleNo = 1;
    let current = { rep: pondVisits[0], cycleNo, visits: [], partialHarvests: [], finalHarvest: null };

    for (const v of pondVisits) {
      const hd = safeParseJson(v.harvest_details);
      const fd = safeParseJson(v.feeding_details);
      if (!hd || typeof hd !== 'object') continue;

      // If previous cycle already completed Final Harvest, start a new cycle for this visit
      if (current.finalHarvest) {
        cycleEntries.push(current);
        cycleNo += 1;
        current = { rep: v, cycleNo, visits: [], partialHarvests: [], finalHarvest: null };
      }

      current.visits.push(v);
      current.rep = v;

      if (hd.final_harvest && typeof hd.final_harvest === 'object') {
        const hasFinal = Object.values(hd.final_harvest).some(
          (val) => val !== null && val !== undefined && String(val).trim() !== ''
        );
        if (hasFinal) {
          current.finalHarvest = {
            ...hd.final_harvest,
            date: hd.final_harvest.date || v.visit_date,
            visit_id: v.id || v.visit_id,
            derived: hd.derived || {},
            visit_feed: fd?.cumulative_feed || fd?.total_feed || hd.derived?.total_feed || hd.derived?.totalFeed || null,
          };
        }
      }

      const partials = Array.isArray(hd.partial_harvests)
        ? hd.partial_harvests
        : (hd.partial_harvest && typeof hd.partial_harvest === 'object' ? [hd.partial_harvest] : []);
      for (const p of partials) {
        if (!p || typeof p !== 'object') continue;
        const hasPData = Object.values(p).some(
          (val) => val !== null && val !== undefined && String(val).trim() !== ''
        );
        if (!hasPData) continue;
        current.partialHarvests.push({
          ...p,
          date: p.date || v.visit_date,
          visit_id: v.visit_id,
          visit_feed: fd?.cumulative_feed || fd?.total_feed || hd.derived?.total_feed || null,
        });
      }
    }

    if (current.partialHarvests.length > 0 || current.finalHarvest) {
      cycleEntries.push(current);
    }
  }

  for (const entry of cycleEntries) {
    // Sort partial harvests chronologically within each cycle
    entry.partialHarvests.sort((a, b) => {
      const da = toExcelDate(a.date)?.getTime() || 0;
      const db = toExcelDate(b.date)?.getTime() || 0;
      if (da !== db) return da - db;
      return (Number(a.harvest_no) || 0) - (Number(b.harvest_no) || 0);
    });

    if (entry.partialHarvests.length > maxPartials) {
      maxPartials = entry.partialHarvests.length;
    }
  }

  // Build dynamic header list & column index sets
  const headers = [...BASE_HEADERS];
  const greenHeaderCols = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  const darkGreenHeaderCols = new Set();
  const yellowCols = new Set([15]);
  const dateCols = new Set([13]);
  const intCols = new Set([15]);
  const decimal2Cols = new Set();

  const partialGroupStarts = [];
  for (let i = 0; i < maxPartials; i += 1) {
    const startCol = headers.length + 1;
    partialGroupStarts.push(startCol);
    const suffix = maxPartials > 1 ? ` ${i + 1}` : '';
    headers.push(
      `Date of Partial Harvest${suffix}`,
      `DOC at Partial Harvest${suffix}`,
      `Count of Partial Harvest${suffix}`,
      `Quantity  of Partial Harvest${suffix} (Kgs)`,
      `Partial Harvestd Seed${suffix}`
    );
    dateCols.add(startCol);
    darkGreenHeaderCols.add(startCol);
    yellowCols.add(startCol + 1);
    intCols.add(startCol + 1);
    darkGreenHeaderCols.add(startCol + 2);
    darkGreenHeaderCols.add(startCol + 3);
    yellowCols.add(startCol + 4);
    intCols.add(startCol + 4);
  }

  // Final Harvest group (5 cols)
  const finalStartCol = headers.length + 1;
  headers.push(
    'Date of Final Harvest ',
    'DOC at Final Harvest',
    'Count Final  Harvest',
    'Quantity at Final Harvest (Kgs)',
    'Final Harvestd Seed'
  );
  dateCols.add(finalStartCol);
  greenHeaderCols.add(finalStartCol);
  yellowCols.add(finalStartCol + 1);
  intCols.add(finalStartCol + 1);
  greenHeaderCols.add(finalStartCol + 2);
  greenHeaderCols.add(finalStartCol + 3);
  yellowCols.add(finalStartCol + 4);
  intCols.add(finalStartCol + 4);

  // Total Material group (5 cols)
  const totalStartCol = headers.length + 1;
  headers.push(
    'Total Quantity Harvested (Kgs)',
    'Cumulative Feed Consumption (Kgs)',
    'FCR',
    'Total No. Harvested',
    'Survival (%)'
  );
  yellowCols.add(totalStartCol);
  decimal2Cols.add(totalStartCol);
  greenHeaderCols.add(totalStartCol + 1);
  yellowCols.add(totalStartCol + 2);
  decimal2Cols.add(totalStartCol + 2);
  yellowCols.add(totalStartCol + 3);
  intCols.add(totalStartCol + 3);
  yellowCols.add(totalStartCol + 4);
  intCols.add(totalStartCol + 4);

  // Trailing columns: Soil Type, Remarks
  const soilCol = headers.length + 1;
  const remarksCol = headers.length + 2;
  headers.push('Soil Type', 'Remarks');
  darkGreenHeaderCols.add(soilCol);
  darkGreenHeaderCols.add(remarksCol);

  const totalCols = headers.length;
  const ws = wb.addWorksheet('Harvest Data');

  // Row 1 & Row 2: Merged title banner N1:<TotalEnd>2
  ws.addRow(new Array(totalCols).fill(''));
  ws.addRow(new Array(totalCols).fill(''));
  const titleEndCol = totalStartCol + 4;
  ws.mergeCells(`N1:${colToLetter(titleEndCol)}2`);
  const titleCell = ws.getCell('N1');
  titleCell.value = 'Harvesting Data Sheet';
  titleCell.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE36B09' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 22;
  ws.getRow(2).height = 22;

  // Row 3: Group headers (Partial Harvest 1..n, Final Harvest, Total Material)
  ws.addRow(new Array(totalCols).fill(''));
  for (let i = 0; i < partialGroupStarts.length; i += 1) {
    const startCol = partialGroupStarts[i];
    const endCol = startCol + 4;
    ws.mergeCells(`${colToLetter(startCol)}3:${colToLetter(endCol)}3`);
    const cell = ws.getCell(3, startCol);
    cell.value = maxPartials > 1 ? `Partial Harvest ${i + 1}` : 'Partial Harvest';
    cell.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: PARTIAL_GROUP_COLORS[i % PARTIAL_GROUP_COLORS.length] },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  ws.mergeCells(`${colToLetter(finalStartCol)}3:${colToLetter(finalStartCol + 4)}3`);
  const finalGroup = ws.getCell(3, finalStartCol);
  finalGroup.value = 'Final Harvest';
  finalGroup.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  finalGroup.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF963734' } };
  finalGroup.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(`${colToLetter(totalStartCol)}3:${colToLetter(totalStartCol + 4)}3`);
  const totalGroup = ws.getCell(3, totalStartCol);
  totalGroup.value = 'Total Material';
  totalGroup.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  totalGroup.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF262626' } };
  totalGroup.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(3).height = 22;

  for (let c = partialGroupStarts[0]; c <= totalStartCol + 4; c += 1) {
    ws.getCell(3, c).border = THIN_BORDER;
  }

  // Row 4: Column headers (explicitly set each cell value & style so no header is ever blank)
  const headerRow = ws.getRow(4);
  headerRow.height = 42;
  for (let c = 1; c <= totalCols; c += 1) {
    const cell = headerRow.getCell(c);
    cell.value = headers[c - 1];
    cell.font = { bold: true, size: 10, color: { argb: 'FF000000' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;

    if (yellowCols.has(c)) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
    } else if (darkGreenHeaderCols.has(c)) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00B050' } };
    } else if (greenHeaderCols.has(c)) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00DA63' } };
    }
  }

  // Data rows starting at row 5
  let serialNo = 1;
  for (const entry of cycleEntries) {
    const r = entry.rep;
    const finalHarvest = entry.finalHarvest;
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

    const rowValues = [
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
      `Cycle ${entry.cycleNo}`,
      areaAcres || '',
      stockingDate || '',
      seedStocked || '',
      { formula: `IFERROR(N${excelRowIdx}/(4000*L${excelRowIdx}),0)`, result: densityVal },
    ];

    // Partial harvest cells (n groups)
    let partialQtySum = 0;
    let partialSeedSum = 0;
    const countedPartialFeedVisitIds = new Set();
    let partialFeedSum = 0;
    const qtyFormulaRefs = [];
    const seedFormulaRefs = [];

    for (let i = 0; i < maxPartials; i += 1) {
      const startCol = partialGroupStarts[i];
      const p = entry.partialHarvests[i] || null;
      const pDate = toExcelDate(p?.date);
      const pDocVal = pDate && stockingDate
        ? diffDaysUtc(pDate, stockingDate)
        : (parseFloat(p?.doc) || 0);
      const pCount = parseFloat(p?.count) || 0;
      const pQty = parseFloat(p?.harvested_quantity || p?.harvested_biomass || p?.biomass || 0) || 0;
      const pSeedVal = pQty > 0 && pCount > 0 ? Math.round(pQty * pCount) : 0;

      partialQtySum += pQty;
      partialSeedSum += pSeedVal;

      if (p) {
        const directFeed = parseFloat(p.total_feed || p.feed || p.feed_consumption || p.cumulative_feed || 0) || 0;
        if (directFeed > 0) {
          partialFeedSum += directFeed;
        } else if (
          p.visit_id &&
          String(p.visit_id) !== String(finalHarvest?.visit_id || '') &&
          !countedPartialFeedVisitIds.has(String(p.visit_id))
        ) {
          const vf = parseFloat(p.visit_feed || 0) || 0;
          if (vf > 0) {
            countedPartialFeedVisitIds.add(String(p.visit_id));
            partialFeedSum += vf;
          }
        }
      }

      const dCol = colToLetter(startCol);
      const cCol = colToLetter(startCol + 2);
      const qCol = colToLetter(startCol + 3);
      const sCol = colToLetter(startCol + 4);
      qtyFormulaRefs.push(`${qCol}${excelRowIdx}`);
      seedFormulaRefs.push(`${sCol}${excelRowIdx}`);

      rowValues.push(
        pDate || '',
        { formula: `IF(OR(${dCol}${excelRowIdx}="",M${excelRowIdx}=""),0,IFERROR((${dCol}${excelRowIdx}-M${excelRowIdx}),0))`, result: pDocVal },
        pCount || 0,
        pQty || 0,
        { formula: `IFERROR((${cCol}${excelRowIdx}*${qCol}${excelRowIdx}),0)`, result: pSeedVal }
      );
    }

    // Final harvest cells (prefer harvested_biomass/harvested_quantity over combined total_biomass)
    const finalDate = toExcelDate(finalHarvest?.date);
    const finalDocVal = finalDate && stockingDate
      ? diffDaysUtc(finalDate, stockingDate)
      : (parseFloat(finalHarvest?.doc) || 0);
    const finalCount = parseFloat(finalHarvest?.count) || 0;
    const finalQty = parseFloat(finalHarvest?.harvested_biomass || finalHarvest?.harvested_quantity || finalHarvest?.total_biomass || 0) || 0;
    const finalSeedVal = finalQty > 0 && finalCount > 0 ? Math.round(finalQty * finalCount) : 0;

    const fDateCol = colToLetter(finalStartCol);
    const fCountCol = colToLetter(finalStartCol + 2);
    const fQtyCol = colToLetter(finalStartCol + 3);
    const fSeedCol = colToLetter(finalStartCol + 4);
    qtyFormulaRefs.push(`${fQtyCol}${excelRowIdx}`);
    seedFormulaRefs.push(`${fSeedCol}${excelRowIdx}`);

    rowValues.push(
      finalDate || '',
      { formula: `IF(OR(${fDateCol}${excelRowIdx}="",M${excelRowIdx}=""),0,IFERROR((${fDateCol}${excelRowIdx}-M${excelRowIdx}),0))`, result: finalDocVal },
      finalCount || 0,
      finalQty || 0,
      { formula: `IFERROR((${fQtyCol}${excelRowIdx}*${fCountCol}${excelRowIdx}),0)`, result: finalSeedVal }
    );

    // Total Material cells (sum of all partial harvests + final harvest)
    const totalQtyVal = partialQtySum + finalQty;
    const rawFinalFeed = finalHarvest?.total_feed
      || finalHarvest?.feed
      || finalHarvest?.cumulative_feed
      || finalHarvest?.visit_feed
      || 0;
    const finalFeedVal = parseFloat(String(rawFinalFeed).replace(/kg/i, '').trim()) || 0;
    const cumFeedVal = partialFeedSum + finalFeedVal;
    const fcrVal = cumFeedVal > 0 && totalQtyVal > 0
      ? Number((cumFeedVal / totalQtyVal).toFixed(4))
      : (parseFloat(r.pond_fcr) || 0);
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
    const totalNoHarvestedVal = partialSeedSum + finalSeedVal;
    // Matches Total Harvest Summary (Partial + Final) survival: (totalHarvestedSeed / seedStocked) * 100
    const survivalVal = totalNoHarvestedVal > 0 && seedStocked > 0
      ? Number(((totalNoHarvestedVal / seedStocked) * 100).toFixed(1))
      : 0;

    const tQtyCol = colToLetter(totalStartCol);
    const tFeedCol = colToLetter(totalStartCol + 1);
    const tSeedCol = colToLetter(totalStartCol + 3);

    rowValues.push(
      { formula: `IFERROR((${qtyFormulaRefs.join('+')}),0)`, result: totalQtyVal },
      cumFeedVal || '',
      fcrEntry,
      { formula: `IFERROR((${seedFormulaRefs.join('+')}),0)`, result: totalNoHarvestedVal },
      survivalVal
    );

    const soilType = r.soil_type || '';
    const remarks = finalHarvest?.remarks || entry.partialHarvests[entry.partialHarvests.length - 1]?.remarks || r.visit_remarks || r.pond_remarks || '';
    rowValues.push(soilType, remarks);

    const dataRow = ws.addRow(rowValues);

    // Number & date formats (only apply date format to actual Date values so 0 displays as 0)
    dateCols.forEach((c) => {
      if (dataRow.getCell(c).value instanceof Date) dataRow.getCell(c).numFmt = 'm/d/yyyy';
    });
    intCols.forEach((c) => {
      dataRow.getCell(c).numFmt = '0';
    });
    decimal2Cols.forEach((c) => {
      dataRow.getCell(c).numFmt = '0.00';
    });
    // Survival (%) with 1 decimal place matching Total Harvest Summary (e.g. 101.3)
    dataRow.getCell(totalStartCol + 4).numFmt = '0.0';

    // Borders & yellow formula column fills
    for (let c = 1; c <= totalCols; c += 1) {
      const cell = dataRow.getCell(c);
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: c === 3 || c === remarksCol ? 'left' : 'center' };
      if (yellowCols.has(c)) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
      }
    }

    serialNo += 1;
  }

  // Column widths
  const baseWidths = [8, 18, 26, 14, 15, 15, 14, 16, 10, 10, 12, 14, 14, 16, 16];
  const groupWidths = [15, 14, 14, 16, 15];
  const widths = [...baseWidths];
  for (let i = 0; i < maxPartials; i += 1) widths.push(...groupWidths);
  widths.push(...groupWidths); // Final Harvest
  widths.push(16, 18, 12, 16, 14); // Total Material
  widths.push(14, 24); // Soil Type, Remarks
  widths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  return ws;
};

module.exports = { buildHarvestDataWorksheet };
