import type { AdminLevel } from '@/types/market';
import type { Language } from '@/lib/i18n/translations';

export interface BoundaryTranslationDictionary {
  breadcrumb: {
    ariaLabel: string;
    countryRoot: string;
    resetView: string;
    countryViewToggle: string;
    provinceViewToggle: string;
    levelBadges: Record<AdminLevel, string>;
    childCountSuffix: {
      district: string;
      ward: string;
      province: string;
    };
  };
  search: {
    placeholder: string;
    noResults: string;
    loading: string;
    aliasTag: string;
    mergedLabel: string;
    keyboardHint: string;
    tierLabels: Record<AdminLevel, string>;
    clearLabel: string;
  };
  drill: {
    clickToDrillDistricts: string;
    clickToDrillWards: string;
    noSubordinateData: string;
  };
}

export const boundaryTranslations: Record<Language, BoundaryTranslationDictionary> = {
  vi: {
    breadcrumb: {
      ariaLabel: 'Điều hướng cấp hành chính',
      countryRoot: 'Việt Nam',
      resetView: 'Về toàn quốc (63 tỉnh/thành)',
      countryViewToggle: 'Toàn quốc',
      provinceViewToggle: '63 Tỉnh/Thành',
      levelBadges: {
        country: 'Quốc gia',
        province: 'Tỉnh/TP',
        district: 'Quận/Huyện',
        ward: 'Phường/Xã',
      },
      childCountSuffix: {
        province: 'tỉnh/thành',
        district: 'quận/huyện',
        ward: 'phường/xã',
      },
    },
    search: {
      placeholder: 'Tìm tỉnh/thành, quận/huyện, phường/xã (VD: cau giay, HCM, Huế)...',
      noResults: 'Không tìm thấy đơn vị hành chính phù hợp',
      loading: 'Đang tải danh mục 113 địa bàn...',
      aliasTag: 'Tên cũ / Sáp nhập 34 tỉnh',
      mergedLabel: 'Sau 07/2025:',
      keyboardHint: '↑↓ di chuyển · Enter chọn · Esc đóng',
      tierLabels: {
        country: 'Quốc gia',
        province: 'Tỉnh / Thành',
        district: 'Quận / Huyện',
        ward: 'Phường / Xã',
      },
      clearLabel: 'Xóa tìm kiếm',
    },
    drill: {
      clickToDrillDistricts: 'Nhấp để xem quận/huyện',
      clickToDrillWards: 'Nhấp để xem phường/xã',
      noSubordinateData: 'Chỉ có dữ liệu cấp hiện tại',
    },
  },
  en: {
    breadcrumb: {
      ariaLabel: 'Administrative level breadcrumb',
      countryRoot: 'Vietnam',
      resetView: 'Reset to 63 provinces',
      countryViewToggle: 'Country',
      provinceViewToggle: '63 Provinces',
      levelBadges: {
        country: 'Country',
        province: 'Province',
        district: 'District',
        ward: 'Ward',
      },
      childCountSuffix: {
        province: 'provinces',
        district: 'districts',
        ward: 'wards',
      },
    },
    search: {
      placeholder: 'Search province, district, ward (e.g. cau giay, HCM, Hue)...',
      noResults: 'No matching administrative unit found',
      loading: 'Loading 113 administrative units...',
      aliasTag: '63 ↔ 34 Alias',
      mergedLabel: 'Post-07/2025:',
      keyboardHint: '↑↓ navigate · Enter select · Esc close',
      tierLabels: {
        country: 'Country',
        province: 'Province / City',
        district: 'District',
        ward: 'Ward / Commune',
      },
      clearLabel: 'Clear search',
    },
    drill: {
      clickToDrillDistricts: 'Click to drill into districts',
      clickToDrillWards: 'Click to drill into wards',
      noSubordinateData: 'Metrics available at current tier only',
    },
  },
};

export function getBoundaryTranslations(language: Language): BoundaryTranslationDictionary {
  return boundaryTranslations[language] ?? boundaryTranslations.vi;
}
