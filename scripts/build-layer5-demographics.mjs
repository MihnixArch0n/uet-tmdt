#!/usr/bin/env node
/**
 * Build Layer 5 official 2025 ward demographics for Thành phố Huế (code "46").
 *
 * Sources (zero fabrication, zero external npm dependencies):
 *   1. Official NQ 1675/NQ-UBTVQH15 ward table (.xlsx from sapnhap.bando.com.vn)
 *      - 40 post-merger 2025 wards/communes (areaKm2, population 2025, QĐ 19/2025/QĐ-TTg code)
 *   2. Official GSO 2025 JSON-stat tables:
 *      - PL.V02.01.json    (reconciliation: GSO 2025 area & average population)
 *      - PL.V02.02-04.json (province genderRatio & urbanizationRate)
 *      - PL.V14.11.json    (province avgMonthlyIncome)
 *      - PL.V08.01.json    (checked only to confirm it is retail sales, not households/ageGroups)
 *   3. Official NSO Intercensal Population and Housing Survey 01/4/2024 (PDF):
 *      - Dieu-tra-Dan-so-giua-ky-2024-31.12-2.pdf
 *      - Table 3 (p. 119): province households (311,862)
 *      - Table 5 (p. 123): province ageGroups 0-14 / 15-64 / 65+ (23.4% / 66.1% / 10.5%)
 *   4. Canonical ward boundaries:
 *      - public/data/wards.geojson (exact FK code, order, and Vietnamese name parity)
 *
 * Outputs (byte-for-byte deterministic):
 *   - /home/hplab/nocow/proj_clones/web/data/layer5/ward_demographics_hue_official.json
 *   - /home/hplab/nocow/proj_clones/web/data/layer5/DATA_SOURCES.md
 *   - /home/hplab/code/uet-tmdt/public/data/ward_demographics.json
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const RETRIEVAL_DATE = '2026-12-29';
const PROVINCE_CODE = '46';
const PROVINCE_NAME = 'Thành phố Huế';
const EXPECTED_WARD_COUNT = 40;
const EXPECTED_PROVINCE_AREA_KM2 = 4947.14;
const EXPECTED_PROVINCE_POPULATION = 1432986;

const PATHS = {
  wardsGeoJson: '/home/hplab/code/uet-tmdt/public/data/wards.geojson',
  xlsx: '/home/hplab/nocow/proj_clones/web/data/layer3-4/bang_dvhc_https___sapnhap.bando.com.vn_bangbieu=diaphanhanhchinhcaptinh_sn.134&kieu=0.xlsx',
  xlsxRefUrlFile: '/home/hplab/nocow/proj_clones/web/data/layer3-4/l.txt',
  gsoV0201: '/home/hplab/nocow/proj_clones/web/data/gso/1/PL.V02.01.json',
  gsoV020204: '/home/hplab/nocow/proj_clones/web/data/gso/2/PL.V02.02-04.json',
  gsoV1411: '/home/hplab/nocow/proj_clones/web/data/gso/3/PL.V14.11.json',
  gsoV0801: '/home/hplab/nocow/proj_clones/web/data/gso/4/PL.V08.01.json',
  nsoIps2024Pdf: '/home/hplab/nocow/proj_clones/web/data/gso/Dieu-tra-Dan-so-giua-ky-2024-31.12-2.pdf',
  archiveDir: '/home/hplab/nocow/proj_clones/web/data/layer5',
  archiveJson: '/home/hplab/nocow/proj_clones/web/data/layer5/ward_demographics_hue_official.json',
  archiveDocs: '/home/hplab/nocow/proj_clones/web/data/layer5/DATA_SOURCES.md',
  publicJson: '/home/hplab/code/uet-tmdt/public/data/ward_demographics.json',
};

const REQUIRED_KEYS = [
  'code',
  'name',
  'level',
  'areaKm2',
  'population',
  'density',
  'households',
  'genderRatio',
  'ageGroups',
  'urbanizationRate',
  'avgMonthlyIncome',
  'dataSource',
];

function decodeXmlEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function readZipEntryUtf8(xlsxPath, entryPath) {
  return execFileSync('unzip', ['-p', xlsxPath, entryPath], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function parseSharedStrings(xml) {
  const strings = [];
  for (const siMatch of xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)) {
    const parts = [];
    for (const tMatch of siMatch[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
      parts.push(decodeXmlEntities(tMatch[1]));
    }
    strings.push(parts.join(''));
  }
  return strings;
}

function parseWorksheetRows(sheetXml, sharedStrings) {
  const rows = [];
  for (const rowMatch of sheetXml.matchAll(/<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowNumber = Number(rowMatch[1]);
    const cells = {};
    for (const cellMatch of rowMatch[2].matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] || '';
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
      if (!refMatch) continue;
      const col = refMatch[1];
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : 'n';

      let value = null;
      if (cellType === 's') {
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        if (vMatch) {
          const idx = Number(vMatch[1]);
          assert.ok(Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length, `Invalid sharedString index ${idx} at row ${rowNumber} col ${col}`);
          value = sharedStrings[idx];
        }
      } else if (cellType === 'inlineStr') {
        const isMatch = body.match(/<is>([\s\S]*?)<\/is>/);
        if (isMatch) {
          value = [...isMatch[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
            .map((m) => decodeXmlEntities(m[1]))
            .join('');
        }
      } else if (cellType === 'str') {
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        value = vMatch ? decodeXmlEntities(vMatch[1]) : null;
      } else {
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        value = vMatch ? vMatch[1].trim() : null;
      }
      cells[col] = value === null ? null : String(value).normalize('NFC').trim();
    }
    rows.push({ rowNumber, cells });
  }
  return rows;
}

function parseViDecimal(raw, label) {
  assert.ok(typeof raw === 'string' && raw.length > 0, `Missing decimal string for ${label}`);
  // Vietnamese formatting uses '.' as thousands separator and ',' as decimal separator.
  const normalized = raw.replace(/\s+/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number(normalized);
  assert.ok(Number.isFinite(num) && num > 0, `Invalid decimal value "${raw}" for ${label}`);
  return num;
}

function parseViInteger(raw, label) {
  assert.ok(typeof raw === 'string' && raw.length > 0, `Missing integer string for ${label}`);
  const normalized = raw.replace(/\s+/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number(normalized);
  assert.ok(Number.isInteger(num) && num > 0, `Invalid integer value "${raw}" for ${label}`);
  return num;
}

function parseXlsxWards(xlsxPath) {
  const sharedStringsXml = readZipEntryUtf8(xlsxPath, 'xl/sharedStrings.xml');
  const sheet1Xml = readZipEntryUtf8(xlsxPath, 'xl/worksheets/sheet1.xml');
  const sharedStrings = parseSharedStrings(sharedStringsXml);
  const rows = parseWorksheetRows(sheet1Xml, sharedStrings);

  const headerRow = rows.find((r) => r.cells.A === 'TT' && r.cells.G?.includes('Mã số ĐVHC'));
  assert.ok(headerRow, 'Could not locate NQ 1675 header row in sheet1.xml');
  assert.ok(headerRow.cells.E?.includes('Diện tích'), `Unexpected column E header: ${headerRow.cells.E}`);
  assert.ok(headerRow.cells.F?.includes('Dân số 2025'), `Unexpected column F header: ${headerRow.cells.F}`);

  const titleRow = rows.find((r) => r.rowNumber === 1);
  const titleText = titleRow?.cells.A ?? '';
  assert.ok(titleText.includes('1675/NQ-UBTVQH15'), `Unexpected title row: ${titleText}`);

  const dataRows = rows.filter((r) => r.rowNumber > headerRow.rowNumber && r.cells.G);
  assert.equal(dataRows.length, EXPECTED_WARD_COUNT, `Expected ${EXPECTED_WARD_COUNT} ward rows in xlsx, got ${dataRows.length}`);

  const wardsByCode = new Map();
  for (const row of dataRows) {
    const code = String(row.cells.G).trim();
    assert.ok(/^\d{5}$/.test(code), `Invalid ward code "${code}" at row ${row.rowNumber}`);
    assert.ok(!wardsByCode.has(code), `Duplicate ward code "${code}" in xlsx`);

    const nameXlsx = String(row.cells.B || '').normalize('NFC').trim();
    const mergedFrom = String(row.cells.C || '').normalize('NFC').trim();
    const adminCenter = String(row.cells.D || '').normalize('NFC').trim();
    const areaKm2 = Number(parseViDecimal(row.cells.E, `areaKm2@${code}`).toFixed(2));
    const population = parseViInteger(row.cells.F, `population@${code}`);

    wardsByCode.set(code, {
      code,
      nameXlsx,
      mergedFrom,
      adminCenter,
      areaKm2,
      population,
    });
  }

  return { titleText, wardsByCode };
}

function readJsonStat(filePath) {
  // GSO PXWeb JSON-stat exports carry a trailing NUL byte (\u0000).
  const raw = fs.readFileSync(filePath, 'utf8').replace(/[\u0000\s]+$/, '');
  const parsed = JSON.parse(raw);
  assert.ok(parsed?.dataset?.dimension && Array.isArray(parsed.dataset.value), `Invalid JSON-stat structure in ${filePath}`);
  return parsed.dataset;
}

function getJsonStatSlice(dataset, matchers) {
  const { id, size } = dataset.dimension;
  assert.equal(id.length, size.length, 'JSON-stat id/size length mismatch');

  const strides = new Array(id.length).fill(1);
  for (let i = id.length - 2; i >= 0; i -= 1) {
    strides[i] = strides[i + 1] * size[i + 1];
  }

  const indicesForDim = id.map((dimKey, dimIdx) => {
    const dim = dataset.dimension[dimKey];
    const labels = dim.category.label;
    const indexMap = dim.category.index;
    const matcher = matchers[dimIdx];
    if (!matcher) {
      return Object.entries(indexMap).sort((a, b) => a[1] - b[1]).map(([k, pos]) => ({
        key: k,
        pos,
        label: String(labels[k]).normalize('NFC'),
      }));
    }
    const found = Object.entries(labels).find(([, label]) => matcher(String(label).normalize('NFC')));
    assert.ok(found, `Could not match "${dimKey}" in ${dataset.label}`);
    const [k, label] = found;
    return { key: k, pos: indexMap[k], label: String(label).normalize('NFC') };
  });

  return {
    getValue: (...positions) => {
      let flat = 0;
      for (let i = 0; i < positions.length; i += 1) {
        flat += positions[i] * strides[i];
      }
      return dataset.value[flat];
    },
    indicesForDim,
  };
}

function parseGsoTables() {
  // 1) PL.V02.01.json — Area, avg population, density (2025)
  const ds01 = readJsonStat(PATHS.gsoV0201);
  const s01 = getJsonStatSlice(ds01, [
    (label) => label === 'Huế',
    (label) => label.includes('2025'),
    null,
  ]);
  const hue01 = s01.indicesForDim[0];
  const yr01 = s01.indicesForDim[1];
  const metrics01 = new Map(
    s01.indicesForDim[2].map((m) => [m.label, s01.getValue(hue01.pos, yr01.pos, m.pos)]),
  );
  const gsoAreaKm2 = Number(Number(metrics01.get('Diện tích (Km2)(*)')).toFixed(2));
  const gsoAvgPopThousands = Number(metrics01.get('Dân số trung bình (Nghìn người)'));
  const gsoAvgPop = Math.round(gsoAvgPopThousands * 1000);
  const gsoDensity = Number(Number(metrics01.get('Mật độ dân số (Người/km2)')).toFixed(1));
  assert.ok(Number.isFinite(gsoAreaKm2) && gsoAreaKm2 > 0, 'Invalid GSO PL.V02.01 area');
  assert.ok(Number.isInteger(gsoAvgPop) && gsoAvgPop > 0, 'Invalid GSO PL.V02.01 population');

  // 2) PL.V02.02-04.json — Avg population by sex & urban/rural (Sơ bộ 2025)
  const ds02 = readJsonStat(PATHS.gsoV020204);
  const s02 = getJsonStatSlice(ds02, [
    (label) => label === 'Huế',
    null,
    (label) => label.includes('2025'),
  ]);
  const hue02 = s02.indicesForDim[0];
  const yr02 = s02.indicesForDim[2];
  const metrics02 = new Map(
    s02.indicesForDim[1].map((m) => [m.label, Number(s02.getValue(hue02.pos, m.pos, yr02.pos))]),
  );
  const total02 = metrics02.get('Tổng số');
  const male02 = metrics02.get('Nam');
  const female02 = metrics02.get('Nữ');
  const urban02 = metrics02.get('Thành thị');
  const rural02 = metrics02.get('Nông thôn');
  assert.ok(total02 > 0 && male02 > 0 && female02 > 0 && urban02 > 0 && rural02 > 0, 'Missing GSO PL.V02.02-04 breakdowns');
  assert.ok(Math.abs(male02 + female02 - total02) < 0.01, `Male+Female mismatch in PL.V02.02-04: ${male02}+${female02} vs ${total02}`);
  assert.ok(Math.abs(urban02 + rural02 - total02) < 0.01, `Urban+Rural mismatch in PL.V02.02-04: ${urban02}+${rural02} vs ${total02}`);

  const malePct = Number(((male02 / total02) * 100).toFixed(1));
  const femalePct = Number(((female02 / total02) * 100).toFixed(1));
  assert.equal(Number((malePct + femalePct).toFixed(1)), 100.0, `Gender ratio does not sum to 100.0: ${malePct} + ${femalePct}`);
  const urbanizationRate = Number(((urban02 / total02) * 100).toFixed(1));

  // Verify no households/age-group indicators exist in PL.V02.02-04
  const metricNames02 = [...metrics02.keys()].join(' | ');
  assert.ok(!/hộ|tuổi|household|age/i.test(metricNames02), `Unexpected demographic dimension in PL.V02.02-04: ${metricNames02}`);

  // 3) PL.V14.11.json — Monthly income per capita by quintile (thousand VND, Sơ bộ 2025)
  const ds14 = readJsonStat(PATHS.gsoV1411);
  const s14 = getJsonStatSlice(ds14, [
    (label) => label === 'Huế',
    (label) => label.includes('2025'),
    null,
  ]);
  const hue14 = s14.indicesForDim[0];
  const yr14 = s14.indicesForDim[1];
  const incomeMetrics = new Map(
    s14.indicesForDim[2].map((m) => [m.label, Number(s14.getValue(hue14.pos, yr14.pos, m.pos))]),
  );
  const avgIncomeThousands = incomeMetrics.get('Bình quân chung');
  assert.ok(Number.isFinite(avgIncomeThousands) && avgIncomeThousands > 0, 'Missing GSO PL.V14.11 average income');
  const avgMonthlyIncome = Math.round(avgIncomeThousands * 1000);

  // 4) PL.V08.01.json — Confirm it is retail sales, NOT households/ageGroups
  const ds08 = readJsonStat(PATHS.gsoV0801);
  const s08 = getJsonStatSlice(ds08, [
    (label) => label === 'Huế',
    (label) => label.includes('2025'),
  ]);
  const retailSalesBillionVnd = Number(Number(s08.getValue(s08.indicesForDim[0].pos, s08.indicesForDim[1].pos)).toFixed(1));
  assert.ok(ds08.label.includes('bán lẻ'), `Unexpected PL.V08.01 label: ${ds08.label}`);

  return {
    v0201: { label: ds01.label, year: yr01.label, areaKm2: gsoAreaKm2, avgPop: gsoAvgPop, density: gsoDensity },
    v020204: {
      label: ds02.label,
      year: yr02.label,
      updated: ds02.updated,
      totalThousands: total02,
      maleThousands: male02,
      femaleThousands: female02,
      urbanThousands: urban02,
      ruralThousands: rural02,
      genderRatio: { male: malePct, female: femalePct },
      urbanizationRate,
    },
    v1411: {
      label: ds14.label,
      year: yr14.label,
      updated: ds14.updated,
      avgIncomeThousands,
      avgMonthlyIncome,
      quintilesThousands: Object.fromEntries([...incomeMetrics.entries()]),
    },
    v0801: {
      label: ds08.label,
      year: s08.indicesForDim[1].label,
      retailSalesBillionVnd,
    },
  };
}

function parseNsoIps2024Pdf(pdfPath) {
  assert.ok(fs.existsSync(pdfPath), `Missing NSO IPS 2024 PDF at ${pdfPath}`);
  const pyScript = `
import json, re, sys, pymupdf
doc = pymupdf.open(sys.argv[1])
out = {}
for p_idx in range(115, 126):
    txt = doc[p_idx].get_text()
    if "Biểu 3" in txt and "Thừa Thiên Huế" in txt:
        tabs = doc[p_idx].find_tables()
        for t in tabs.tables:
            for row in t.extract():
                for cell in row:
                    if cell and "Thừa Thiên Huế" in cell:
                        for line in cell.splitlines():
                            if "Thừa Thiên Huế" in line:
                                nums = re.findall(r"\\d+", line.replace("Thừa Thiên Huế", ""))
                                if len(nums) >= 3:
                                    out["householdsTotal"] = int(nums[0])
                                    out["householdsUrban"] = int(nums[1])
                                    out["householdsRural"] = int(nums[2])
                                    out["table3Page"] = p_idx + 1
    if "Biểu 5" in txt and "Thừa Thiên Huế" in txt:
        tabs = doc[p_idx].find_tables()
        for t in tabs.tables:
            for row in t.extract():
                for cell in row:
                    if cell and "Thừa Thiên Huế" in cell:
                        for line in cell.splitlines():
                            if "Thừa Thiên Huế" in line:
                                nums = [float(x.replace(",", ".")) for x in re.findall(r"\\d+,\\d+", line)]
                                if len(nums) >= 8:
                                    out["sexRatioTotal"] = nums[0]
                                    out["dependencyRatio"] = nums[3]
                                    out["age0To14"] = nums[4]
                                    out["age15To64"] = nums[5]
                                    out["age65Plus"] = nums[6]
                                    out["agingIndex"] = nums[7]
                                    out["table5Page"] = p_idx + 1
print(json.dumps(out))
`;
  const stdout = execFileSync('python3', ['-c', pyScript, pdfPath], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const lines = stdout.trim().split('\n').filter(Boolean);
  const parsed = JSON.parse(lines[lines.length - 1]);
  assert.ok(Number.isInteger(parsed.householdsTotal) && parsed.householdsTotal > 0, 'Failed to parse Hue households from NSO IPS 2024 Table 3');
  assert.ok(
    typeof parsed.age0To14 === 'number' &&
    typeof parsed.age15To64 === 'number' &&
    typeof parsed.age65Plus === 'number',
    'Failed to parse Hue ageGroups from NSO IPS 2024 Table 5',
  );
  assert.equal(
    Number((parsed.age0To14 + parsed.age15To64 + parsed.age65Plus).toFixed(1)),
    100.0,
    `Age groups do not sum to 100.0: ${parsed.age0To14} + ${parsed.age15To64} + ${parsed.age65Plus}`,
  );
  return parsed;
}

function validateSchemaAndParity(records, wardsGeoFeatures) {
  assert.equal(records.length, EXPECTED_WARD_COUNT + 1, `Expected ${EXPECTED_WARD_COUNT + 1} rows`);

  for (const [idx, rec] of records.entries()) {
    assert.deepEqual(Object.keys(rec), REQUIRED_KEYS, `Unexpected keys on row ${idx} (${rec.code})`);
    assert.equal(rec.dataSource, 'official', `Row ${rec.code} must have dataSource="official"`);
    assert.ok(typeof rec.code === 'string' && rec.code.length > 0);
    assert.ok(typeof rec.name === 'string' && rec.name.length > 0);
    assert.ok(rec.level === 'province' || rec.level === 'ward');
    assert.ok(typeof rec.areaKm2 === 'number' && Number.isFinite(rec.areaKm2) && rec.areaKm2 > 0);
    assert.ok(typeof rec.population === 'number' && Number.isInteger(rec.population) && rec.population > 0);
    assert.ok(typeof rec.density === 'number' && Number.isFinite(rec.density) && rec.density > 0);

    if (rec.level === 'province') {
      assert.equal(idx, 0, 'Province row must be at index 0');
      assert.ok(typeof rec.households === 'number' && Number.isInteger(rec.households) && rec.households > 0);
      assert.ok(rec.genderRatio && typeof rec.genderRatio.male === 'number' && typeof rec.genderRatio.female === 'number');
      assert.equal(Number((rec.genderRatio.male + rec.genderRatio.female).toFixed(1)), 100.0);
      assert.ok(
        rec.ageGroups &&
        typeof rec.ageGroups.age0To14 === 'number' &&
        typeof rec.ageGroups.age15To64 === 'number' &&
        typeof rec.ageGroups.age65Plus === 'number',
      );
      assert.equal(
        Number((rec.ageGroups.age0To14 + rec.ageGroups.age15To64 + rec.ageGroups.age65Plus).toFixed(1)),
        100.0,
      );
      assert.ok(typeof rec.urbanizationRate === 'number' && rec.urbanizationRate > 0 && rec.urbanizationRate <= 100);
      assert.ok(typeof rec.avgMonthlyIncome === 'number' && Number.isInteger(rec.avgMonthlyIncome) && rec.avgMonthlyIncome > 0);
    } else {
      assert.equal(rec.households, null, `Ward ${rec.code} households must be null (not published)`);
      assert.equal(rec.ageGroups, null, `Ward ${rec.code} ageGroups must be null (not published)`);
      assert.equal(rec.genderRatio, null, `Ward ${rec.code} genderRatio must be null`);
      assert.equal(rec.urbanizationRate, null, `Ward ${rec.code} urbanizationRate must be null`);
      assert.equal(rec.avgMonthlyIncome, null, `Ward ${rec.code} avgMonthlyIncome must be null`);
    }

    const expectedDensity = Number((rec.population / rec.areaKm2).toFixed(1));
    assert.equal(rec.density, expectedDensity, `Density mismatch on ${rec.code}: ${rec.density} !== ${expectedDensity}`);
  }

  const provinceRow = records[0];
  const wardRows = records.slice(1);
  assert.equal(provinceRow.level, 'province');
  assert.equal(provinceRow.code, PROVINCE_CODE);
  assert.equal(provinceRow.name, PROVINCE_NAME);
  assert.equal(provinceRow.areaKm2, EXPECTED_PROVINCE_AREA_KM2);
  assert.equal(provinceRow.population, EXPECTED_PROVINCE_POPULATION);
  assert.equal(provinceRow.density, 289.7);

  // Exact 40/40 code, order, name, and areaKm2 parity with wards.geojson
  assert.equal(wardRows.length, wardsGeoFeatures.length);
  let sumPop = 0;
  let sumArea = 0;
  for (let i = 0; i < wardRows.length; i += 1) {
    const w = wardRows[i];
    const f = wardsGeoFeatures[i].properties;
    assert.equal(w.code, String(f.code), `Order/code mismatch at index ${i}`);
    assert.equal(w.name, String(f.name), `Name mismatch for ward ${w.code}`);
    assert.ok(Math.abs(w.areaKm2 - Number(f.areaKm2)) <= 0.001, `Area mismatch for ward ${w.code}: ${w.areaKm2} vs ${f.areaKm2}`);
    sumPop += w.population;
    sumArea += w.areaKm2;
  }

  assert.equal(sumPop, provinceRow.population, `Population sum mismatch: ${sumPop} !== ${provinceRow.population}`);
  assert.equal(Number(sumArea.toFixed(2)), provinceRow.areaKm2, `Area sum mismatch: ${sumArea.toFixed(2)} !== ${provinceRow.areaKm2}`);
  assert.equal(wardRows.filter((r) => r.dataSource === 'mock').length, 0);
}

function buildDataSourcesMarkdown({
  titleText,
  xlsxRefUrl,
  records,
  gso,
  ips2024,
  nameNormalizations,
  sha256Hex,
  byteLength,
}) {
  const province = records[0];
  const wards = records.slice(1);
  const byPopAsc = [...wards].sort((a, b) => a.population - b.population);
  const byDensityAsc = [...wards].sort((a, b) => a.density - b.density);
  const byAreaAsc = [...wards].sort((a, b) => a.areaKm2 - b.areaKm2);
  const fmtInt = (n) => n.toLocaleString('en-US');

  const lines = [
    '# Layer 5 Official Demographics Dataset — Thành phố Huế (Code `"46"`)',
    '',
    `- **Build / Retrieval Date:** ${RETRIEVAL_DATE}`,
    `- **Province:** ${PROVINCE_NAME} (\`code: "${PROVINCE_CODE}"\`, 40 post-merger 2025 wards/communes: 21 Wards, 19 Communes)`,
    '- **Data Provenance:** `dataSource: "official"` on **41/41** rows (0 mock records)',
    '- **Output File:** `public/data/ward_demographics.json` (archived at `ward_demographics_hue_official.json`)',
    `- **Size / SHA-256:** ${byteLength} bytes (\`${sha256Hex}\`)`,
    '',
    '## Authoritative Sources',
    '1. **Nghị quyết 1675/NQ-UBTVQH15 (2025 Administrative Merger) — Ward Area & Population:**',
    `   - Local snapshot: \`layer3-4/bang_dvhc_https___sapnhap.bando.com.vn_bangbieu=diaphanhanhchinhcaptinh_sn.134&kieu=0.xlsx\``,
    `   - Sheet title: \`${titleText}\``,
    `   - Reference URL recorded in \`layer3-4/l.txt\`: ${xlsxRefUrl}`,
    '   - Ward codes per **Quyết định 19/2025/QĐ-TTg** (exact 40/40 code parity with `public/data/wards.geojson`).',
    '2. **General Statistics Office (GSO / Cục Thống kê) 2025 Official JSON-stat Tables:**',
    `   - \`gso/1/PL.V02.01.json\` — ${gso.v0201.label} (\`${gso.v0201.year}\`): area \`${gso.v0201.areaKm2.toFixed(2)}\` km², average population \`${fmtInt(gso.v0201.avgPop)}\`, density \`${gso.v0201.density.toFixed(1)}\` people/km².`,
    `   - \`gso/2/PL.V02.02-04.json\` — ${gso.v020204.label} (\`${gso.v020204.year}\`, updated \`${gso.v020204.updated}\`): total \`${gso.v020204.totalThousands.toFixed(3)}\` thousand (male \`${gso.v020204.maleThousands.toFixed(3)}\` = **${province.genderRatio.male}%**, female \`${gso.v020204.femaleThousands.toFixed(3)}\` = **${province.genderRatio.female}%**; urban \`${gso.v020204.urbanThousands.toFixed(3)}\` = **${province.urbanizationRate}%**, rural \`${gso.v020204.ruralThousands.toFixed(3)}\`).`,
    `   - \`gso/3/PL.V14.11.json\` — ${gso.v1411.label} (\`${gso.v1411.year}\`, updated \`${gso.v1411.updated}\`): overall monthly average income per capita \`${gso.v1411.avgIncomeThousands.toFixed(2)}\` thousand VND = **${fmtInt(province.avgMonthlyIncome)} VND/month**.`,
    `   - \`gso/4/PL.V08.01.json\` — Checked and confirmed to be **${gso.v0801.label}** (\`${gso.v0801.year}\`: \`${gso.v0801.retailSalesBillionVnd.toFixed(1)}\` billion VND for Huế), **not** households or age-group statistics.`,
    '   - *Note:* Raw GSO PXWeb JSON-stat exports contained a single trailing NUL byte (`\\u0000`), stripped cleanly before parsing.',
    '3. **NSO Intercensal Population and Housing Survey 01/4/2024 (Điều tra Dân số và Nhà ở giữa kỳ 2024):**',
    '   - Local archive: `gso/Dieu-tra-Dan-so-giua-ky-2024-31.12-2.pdf`',
    '   - Official URL: https://www.nso.gov.vn/wp-content/uploads/2024/12/Dieu-tra-Dan-so-giua-ky-2024-31.12-2.pdf',
    `   - **Biểu 3 (PDF p. ${ips2024.table3Page}) — Số hộ dân cư:** **${fmtInt(ips2024.householdsTotal)}** hộ (Thành thị: ${fmtInt(ips2024.householdsUrban)}, Nông thôn: ${fmtInt(ips2024.householdsRural)}).`,
    `   - **Biểu 5 (PDF p. ${ips2024.table5Page}) — Cơ cấu dân số theo 3 nhóm tuổi chuẩn NSO:** 0–14 tuổi: **${ips2024.age0To14}%**, 15–64 tuổi: **${ips2024.age15To64}%**, 65+ tuổi: **${ips2024.age65Plus}%** (tỷ số phụ thuộc chung: ${ips2024.dependencyRatio}%, chỉ số già hóa: ${ips2024.agingIndex}%).`,
    '',
    '## Reconciliation: NQ 1675 Administrative Population vs GSO 2025 Average Population',
    '| Metric | Official NQ 1675 (used in dataset) | GSO 2025 Statistical Table | Delta |',
    '| :--- | ---: | ---: | ---: |',
    `| Population | **${fmtInt(province.population)}** (exact sum of 40 wards) | ${fmtInt(gso.v0201.avgPop)} (\`PL.V02.01\` avg resident pop) | +${fmtInt(province.population - gso.v0201.avgPop)} |`,
    `| Area (km²) | **${province.areaKm2.toFixed(2)}** (exact sum of 40 wards & \`wards.geojson\`) | ${gso.v0201.areaKm2.toFixed(2)} (\`PL.V02.01\`) | +${(province.areaKm2 - gso.v0201.areaKm2).toFixed(2)} |`,
    `| Density (people/km²) | **${province.density.toFixed(1)}** (\`population / areaKm2\`) | ${gso.v0201.density.toFixed(1)} (\`PL.V02.01\`) | +${(province.density - gso.v0201.density).toFixed(1)} |`,
    '',
    'Why the two official population figures differ: **Nghị quyết 1675/NQ-UBTVQH15** reports the 2025 administrative merger population (including permanent and registered residents used for ward-level reorganization, matching `gis.vn` and summing exactly to **1,432,986** across the 40 post-merger units), whereas **GSO `PL.V02.01` / `PL.V02.02-04`** reports the annual average resident population estimate (**1,190,336**). This dataset uses the **NQ 1675** figure for both the province total and the 40 ward rows so `sum(40 wards population) === province.population` with zero discrepancy, while sourcing structural ratios (`genderRatio`, `urbanizationRate`) and income (`avgMonthlyIncome`) from GSO 2025.',
    '',
    '## No-Fabrication Policy (Unpublished Sub-Metrics Set to `null`)',
    '- **Province row (`code: "46"`):** All indicators populated from official NQ 1675, GSO 2025, and NSO Intercensal Survey 2024 (`households` & `ageGroups`).',
    '- **All 40 Ward rows (`level: "ward"`):**',
    '  - `households: null`, `genderRatio: null`, `ageGroups: null`, `urbanizationRate: null`, `avgMonthlyIncome: null` — NQ 1675/NQ-UBTVQH15 only publishes official post-merger `areaKm2` and `population` at ward level, and NSO IPS 2024 is representative at province level for age structure. None of these sub-metrics are synthetically disaggregated.',
    '',
    '## Vietnamese Name Normalization (Tone Placement Parity with `wards.geojson`)',
    'Exact `code` and `name` strings are taken from `public/data/wards.geojson` to guarantee 100% foreign-key and label parity. The 5 orthographic tone-placement differences between the `.xlsx` (old-style) and `wards.geojson` (new-style) are:',
    ...nameNormalizations.map((d) => `- \`${d.code}\`: \`${d.xlsx}\` → \`${d.geo}\``),
    '',
    '## Summary Statistics (40 Official Wards/Communes)',
    '| Indicator | Minimum | Maximum | Sum / Province |',
    '| :--- | :--- | :--- | ---: |',
    `| Population (people) | **${fmtInt(byPopAsc[0].population)}** (${byPopAsc[0].name}, \`${byPopAsc[0].code}\`) | **${fmtInt(byPopAsc[byPopAsc.length - 1].population)}** (${byPopAsc[byPopAsc.length - 1].name}, \`${byPopAsc[byPopAsc.length - 1].code}\`) | ${fmtInt(province.population)} |`,
    `| Area (km²) | **${byAreaAsc[0].areaKm2.toFixed(2)}** (${byAreaAsc[0].name}, \`${byAreaAsc[0].code}\`) | **${byAreaAsc[byAreaAsc.length - 1].areaKm2.toFixed(2)}** (${byAreaAsc[byAreaAsc.length - 1].name}, \`${byAreaAsc[byAreaAsc.length - 1].code}\`) | ${province.areaKm2.toFixed(2)} |`,
    `| Density (people/km²) | **${byDensityAsc[0].density.toFixed(1)}** (${byDensityAsc[0].name}, \`${byDensityAsc[0].code}\`) | **${byDensityAsc[byDensityAsc.length - 1].density.toFixed(1)}** (${byDensityAsc[byDensityAsc.length - 1].name}, \`${byDensityAsc[byDensityAsc.length - 1].code}\`) | ${province.density.toFixed(1)} |`,
    '',
    '## Full Reconciliation Table (Province + 40 Wards)',
    '| Code | Name | Level | Area (km²) | Population | Density (/km²) | Data Source |',
    '| :--- | :--- | :--- | ---: | ---: | ---: | :--- |',
    ...records.map(
      (r) => `| \`${r.code}\` | ${r.name} | \`${r.level}\` | ${r.areaKm2.toFixed(2)} | ${fmtInt(r.population)} | ${r.density.toFixed(1)} | \`${r.dataSource}\` |`,
    ),
    '',
  ];

  return lines.join('\n');
}

function main() {
  const wardsGeo = JSON.parse(fs.readFileSync(PATHS.wardsGeoJson, 'utf8'));
  assert.equal(wardsGeo.type, 'FeatureCollection');
  assert.equal(wardsGeo.features.length, EXPECTED_WARD_COUNT);

  const { titleText, wardsByCode } = parseXlsxWards(PATHS.xlsx);
  const gso = parseGsoTables();
  const ips2024 = parseNsoIps2024Pdf(PATHS.nsoIps2024Pdf);
  const xlsxRefUrl = fs.existsSync(PATHS.xlsxRefUrlFile)
    ? fs.readFileSync(PATHS.xlsxRefUrlFile, 'utf8').trim()
    : '';

  const nameNormalizations = [];
  const wardRecords = [];
  let sumAreaRaw = 0;
  let sumPopulation = 0;

  for (const feature of wardsGeo.features) {
    const code = String(feature.properties.code).trim();
    const name = String(feature.properties.name).normalize('NFC');
    const xlsxWard = wardsByCode.get(code);
    assert.ok(xlsxWard, `Ward ${code} (${name}) from wards.geojson missing in NQ 1675 xlsx`);

    if (xlsxWard.nameXlsx !== name) {
      nameNormalizations.push({ code, xlsx: xlsxWard.nameXlsx, geo: name });
    }

    const areaKm2 = xlsxWard.areaKm2;
    const population = xlsxWard.population;
    const density = Number((population / areaKm2).toFixed(1));
    sumAreaRaw += areaKm2;
    sumPopulation += population;

    wardRecords.push({
      code,
      name,
      level: 'ward',
      areaKm2,
      population,
      density,
      households: null,
      genderRatio: null,
      ageGroups: null,
      urbanizationRate: null,
      avgMonthlyIncome: null,
      dataSource: 'official',
    });
  }

  const provinceAreaKm2 = Number(sumAreaRaw.toFixed(2));
  const provinceDensity = Number((sumPopulation / provinceAreaKm2).toFixed(1));

  const provinceRecord = {
    code: PROVINCE_CODE,
    name: PROVINCE_NAME,
    level: 'province',
    areaKm2: provinceAreaKm2,
    population: sumPopulation,
    density: provinceDensity,
    households: ips2024.householdsTotal,
    genderRatio: gso.v020204.genderRatio,
    ageGroups: {
      age0To14: ips2024.age0To14,
      age15To64: ips2024.age15To64,
      age65Plus: ips2024.age65Plus,
    },
    urbanizationRate: gso.v020204.urbanizationRate,
    avgMonthlyIncome: gso.v1411.avgMonthlyIncome,
    dataSource: 'official',
  };

  const records = [provinceRecord, ...wardRecords];
  validateSchemaAndParity(records, wardsGeo.features);

  const jsonContent = JSON.stringify(records);
  assert.ok(!jsonContent.includes('\uFFFD'), 'Detected U+FFFD mojibake in serialized JSON');
  const jsonBuf = Buffer.from(jsonContent, 'utf8');
  const sha256Hex = createHash('sha256').update(jsonBuf).digest('hex');

  const mdContent = buildDataSourcesMarkdown({
    titleText,
    xlsxRefUrl,
    records,
    gso,
    ips2024,
    nameNormalizations,
    sha256Hex,
    byteLength: jsonBuf.length,
  });
  assert.ok(!mdContent.includes('\uFFFD'), 'Detected U+FFFD mojibake in DATA_SOURCES.md');

  fs.mkdirSync(PATHS.archiveDir, { recursive: true });
  fs.writeFileSync(PATHS.archiveJson, jsonBuf);
  fs.writeFileSync(PATHS.archiveDocs, mdContent, 'utf8');
  fs.writeFileSync(PATHS.publicJson, jsonBuf);

  const pops = wardRecords.map((w) => w.population);
  const dens = wardRecords.map((w) => w.density);
  console.log(JSON.stringify({
    province: provinceRecord,
    wardCount: wardRecords.length,
    sumPopulation,
    sumAreaKm2: provinceAreaKm2,
    wardPopMin: Math.min(...pops),
    wardPopMax: Math.max(...pops),
    wardDensityMin: Math.min(...dens),
    wardDensityMax: Math.max(...dens),
    gsoReconciliation: {
      v0201AvgPop: gso.v0201.avgPop,
      v0201AreaKm2: gso.v0201.areaKm2,
      v0801RetailSalesBillionVnd: gso.v0801.retailSalesBillionVnd,
    },
    nameNormalizations: nameNormalizations.length,
    bytes: jsonBuf.length,
    sha256: sha256Hex,
  }, null, 2));
}

main();
