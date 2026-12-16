import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { translateCategoryName } from '@/lib/i18n/categoryTranslations';
import type { EcommerceMetric } from '@/types/market';

describe('translateCategoryName', () => {
  it('preserves original Vietnamese labels when language is vi', () => {
    assert.equal(translateCategoryName('FMCG & Mỹ phẩm', 'vi'), 'FMCG & Mỹ phẩm');
    assert.equal(
      translateCategoryName('Công nghệ & Điện tử', 'vi'),
      'Công nghệ & Điện tử'
    );
  });

  it('translates all known Vietnamese e-commerce categories into English with whitespace/case normalization', () => {
    assert.equal(translateCategoryName('FMCG & Mỹ phẩm', 'en'), 'FMCG & Cosmetics');
    assert.equal(
      translateCategoryName('  thời trang  &  phụ kiện ', 'en'),
      'Fashion & Accessories'
    );
    assert.equal(translateCategoryName('Nhà cửa & Gia dụng', 'en'), 'Home & Living');
    assert.equal(translateCategoryName('Bách hóa & Thực phẩm', 'en'), 'Groceries & Food');
    assert.equal(translateCategoryName('Công nghệ & Điện tử', 'en'), 'Tech & Electronics');
    assert.equal(translateCategoryName('Mẹ & Bé', 'en'), 'Mom & Baby');
  });

  it('falls back gracefully to the original label for unknown categories', () => {
    assert.equal(translateCategoryName('Sách & Văn phòng phẩm', 'en'), 'Sách & Văn phòng phẩm');
  });

  it('covers 100% of distinct topCategories labels present in public/data/ecommerce.json', () => {
    const filePath = path.join(process.cwd(), 'public', 'data', 'ecommerce.json');
    const records = JSON.parse(fs.readFileSync(filePath, 'utf8')) as EcommerceMetric[];
    const uniqueCategories = new Set<string>();

    for (const record of records) {
      for (const item of record.topCategories ?? []) {
        if (typeof item?.category === 'string' && item.category.trim().length > 0) {
          uniqueCategories.add(item.category);
        }
      }
    }

    assert.ok(uniqueCategories.size > 0, 'Expected topCategories in ecommerce.json');

    for (const rawCategory of uniqueCategories) {
      const translated = translateCategoryName(rawCategory, 'en');
      assert.notEqual(
        translated,
        rawCategory,
        `Missing English category translation for "${rawCategory}"`
      );
      assert.ok(translated.length > 0);
    }
  });
});
