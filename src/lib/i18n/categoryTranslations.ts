import type { Language } from '@/lib/i18n/translations';

const CATEGORY_EN_MAP: Record<string, string> = {
  'fmcg & mỹ phẩm': 'FMCG & Cosmetics',
  'thời trang & phụ kiện': 'Fashion & Accessories',
  'nhà cửa & gia dụng': 'Home & Living',
  'bách hóa & thực phẩm': 'Groceries & Food',
  'công nghệ & điện tử': 'Tech & Electronics',
  'mẹ & bé': 'Mom & Baby',
};

/**
 * Translates raw Vietnamese e-commerce category labels from `public/data/ecommerce.json`
 * into the active UI/AI language. Falls back gracefully to the original string if unknown.
 */
export function translateCategoryName(category: string, language: Language): string {
  if (language === 'vi' || typeof category !== 'string') {
    return category;
  }
  const normalized = category.trim().replace(/\s+/g, ' ').toLowerCase();
  return CATEGORY_EN_MAP[normalized] ?? category;
}
