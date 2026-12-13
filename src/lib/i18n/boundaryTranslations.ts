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
      province: string;
      ward: string;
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
    clickToDrillWards: string;
    noSubordinateData: string;
  };
}

export const boundaryTranslations: Record<Language, BoundaryTranslationDictionary> = {
  vi: {
    breadcrumb: {
      ariaLabel: 'Điều hướng cấp hành chính',
      countryRoot: 'Việt Nam',
      resetView: 'Về toàn quốc (34 tỉnh/thành)',
      countryViewToggle: 'Toàn quốc',
      provinceViewToggle: '34 Tỉnh/Thành',
      levelBadges: {
        country: 'Quốc gia',
        province: 'Tỉnh/TP',
        ward: 'Phường/Xã',
      },
      childCountSuffix: {
        province: 'tỉnh/thành',
        ward: 'phường/xã/đặc khu',
      },
    },
    search: {
      placeholder: 'Tìm tỉnh/thành, phường/xã, đặc khu (VD: ba dinh, HCM, Huế)...',
      noResults: 'Không tìm thấy đơn vị hành chính phù hợp',
      loading: 'Đang tải danh mục 3.356 địa bàn...',
      aliasTag: 'Tên cũ / Sáp nhập 34 tỉnh',
      mergedLabel: 'Sau 07/2025:',
      keyboardHint: '↑↓ di chuyển · Enter chọn · Esc đóng',
      tierLabels: {
        country: 'Quốc gia',
        province: 'Tỉnh / Thành',
        ward: 'Phường / Xã / Đặc khu',
      },
      clearLabel: 'Xóa tìm kiếm',
    },
    drill: {
      clickToDrillWards: 'Nhấp để xem phường/xã/đặc khu',
      noSubordinateData: 'Chỉ có dữ liệu cấp hiện tại',
    },
  },
  en: {
    breadcrumb: {
      ariaLabel: 'Administrative level breadcrumb',
      countryRoot: 'Vietnam',
      resetView: 'Reset to 34 provinces',
      countryViewToggle: 'Country',
      provinceViewToggle: '34 Provinces',
      levelBadges: {
        country: 'Country',
        province: 'Province',
        ward: 'Ward',
      },
      childCountSuffix: {
        province: 'provinces',
        ward: 'wards / special zones',
      },
    },
    search: {
      placeholder: 'Search province, ward, special zone (e.g. ba dinh, HCM, Hue)...',
      noResults: 'No matching administrative unit found',
      loading: 'Loading 3,356 administrative units...',
      aliasTag: '63 ↔ 34 Alias',
      mergedLabel: 'Post-07/2025:',
      keyboardHint: '↑↓ navigate · Enter select · Esc close',
      tierLabels: {
        country: 'Country',
        province: 'Province / City',
        ward: 'Ward / Commune / Special Zone',
      },
      clearLabel: 'Clear search',
    },
    drill: {
      clickToDrillWards: 'Click to drill into wards',
      noSubordinateData: 'Metrics available at current tier only',
    },
  },
};

export function getBoundaryTranslations(language: Language): BoundaryTranslationDictionary {
  return boundaryTranslations[language] ?? boundaryTranslations.vi;
}
