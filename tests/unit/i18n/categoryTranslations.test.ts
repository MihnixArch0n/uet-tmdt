import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getSearchEntityLabel } from '@/lib/i18n/boundaryTranslations';
import {
  COMPANY_INDUSTRY_COLORS,
  POI_CATEGORY_COLORS,
  ROAD_CLASS_COLORS,
  getCompanyIndustryLabel,
  getEmployeeBandLabel,
  getPoiCategoryLabel,
  getRoadClassLabel,
} from '@/lib/i18n/categoryTranslations';
import type { SearchEntityType } from '@/types/boundaries';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_EMPLOYEE_BANDS,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
} from '@/types/market';

describe('i18n category & entity translations', () => {
  it('provides distinct VI and EN labels and colors for all 6 POI categories', () => {
    for (const cat of ALL_POI_CATEGORIES) {
      const vi = getPoiCategoryLabel(cat, 'vi');
      const en = getPoiCategoryLabel(cat, 'en');
      assert.ok(vi.length > 0 && vi !== cat, `Missing VI label for POI category ${cat}`);
      assert.ok(en.length > 0 && en !== cat, `Missing EN label for POI category ${cat}`);
      assert.match(POI_CATEGORY_COLORS[cat], /^#[0-9a-f]{6}$/i);
    }
  });

  it('provides VI and EN labels and colors for all 7 company industries', () => {
    for (const ind of ALL_COMPANY_INDUSTRIES) {
      const vi = getCompanyIndustryLabel(ind, 'vi');
      const en = getCompanyIndustryLabel(ind, 'en');
      assert.ok(vi.length > 0 && vi !== ind, `Missing VI label for industry ${ind}`);
      assert.ok(en.length > 0 && en !== ind, `Missing EN label for industry ${ind}`);
      assert.match(COMPANY_INDUSTRY_COLORS[ind], /^#[0-9a-f]{6}$/i);
    }
  });

  it('provides VI and EN labels for all 4 employee bands', () => {
    for (const band of ALL_EMPLOYEE_BANDS) {
      const vi = getEmployeeBandLabel(band, 'vi');
      const en = getEmployeeBandLabel(band, 'en');
      assert.ok(vi.length > 0 && vi !== band, `Missing VI label for band ${band}`);
      assert.ok(en.length > 0 && en !== band, `Missing EN label for band ${band}`);
    }
  });

  it('provides VI and EN labels and colors for all 3 road classes', () => {
    for (const cls of ALL_ROAD_CLASSES) {
      const vi = getRoadClassLabel(cls, 'vi');
      const en = getRoadClassLabel(cls, 'en');
      assert.ok(vi.length > 0 && vi !== cls, `Missing VI label for roadClass ${cls}`);
      assert.ok(en.length > 0 && en !== cls, `Missing EN label for roadClass ${cls}`);
      assert.match(ROAD_CLASS_COLORS[cls], /^#[0-9a-f]{6}$/i);
    }
  });

  it('provides VI and EN labels for all 5 search entity types', () => {
    const types: SearchEntityType[] = ['province', 'ward', 'company', 'poi', 'road'];
    for (const type of types) {
      const vi = getSearchEntityLabel(type, 'vi');
      const en = getSearchEntityLabel(type, 'en');
      assert.ok(vi.length > 0, `Missing VI search entity label for ${type}`);
      assert.ok(en.length > 0, `Missing EN search entity label for ${type}`);
    }
  });
});
