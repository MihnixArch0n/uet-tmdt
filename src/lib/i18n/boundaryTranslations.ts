import type { AdminLevel, WardUnitType } from '@/types/market';
import type { Language } from '@/lib/i18n/translations';

export interface BoundaryTranslationDictionary {
  wardUnitTypes: Record<WardUnitType, string>;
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
    wardUnitTypes: {
      'Phường': 'Phường',
      'Xã': 'Xã',
      'Đặc khu': 'Đặc khu',
    },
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
    wardUnitTypes: {
      'Phường': 'Ward',
      'Xã': 'Commune',
      'Đặc khu': 'Special Zone',
    },
    breadcrumb: {
      ariaLabel: 'Administrative level breadcrumb',
      countryRoot: 'Vietnam',
      resetView: 'Reset to 34 provinces',
      countryViewToggle: 'Country',
      provinceViewToggle: '34 Provinces',
      levelBadges: {
        country: 'Country',
        province: 'Province / City',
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

function stripVietnameseDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim();
}

export function getLocalizedWardUnitType(
  unitType: WardUnitType | undefined,
  language: Language
): string | undefined {
  if (!unitType) return undefined;
  return getBoundaryTranslations(language).wardUnitTypes[unitType] ?? unitType;
}

export function formatFallbackEnglishRegionName(viName: string): string {
  const trimmed = viName.trim();
  if (!trimmed) return viName;
  if (trimmed === 'Việt Nam') return 'Vietnam';

  if (trimmed.startsWith('Thành phố ')) {
    const rest = trimmed.slice('Thành phố '.length).trim();
    if (rest === 'Hà Nội') return 'Hanoi City';
    if (rest === 'Hải Phòng') return 'Hai Phong City';
    return `${stripVietnameseDiacritics(rest)} City`;
  }
  if (trimmed.startsWith('Tỉnh ')) {
    const rest = trimmed.slice('Tỉnh '.length).trim();
    return `${stripVietnameseDiacritics(rest)} Province`;
  }
  if (trimmed.startsWith('Phường ')) {
    const rest = trimmed.slice('Phường '.length).trim();
    return `${stripVietnameseDiacritics(rest)} Ward`;
  }
  if (trimmed.startsWith('Xã ')) {
    const rest = trimmed.slice('Xã '.length).trim();
    return `${stripVietnameseDiacritics(rest)} Commune`;
  }
  if (trimmed.startsWith('Đặc khu ')) {
    const rest = trimmed.slice('Đặc khu '.length).trim();
    return `${stripVietnameseDiacritics(rest)} Special Zone`;
  }

  return trimmed;
}

export function getLocalizedRegionName(
  region: { name: string; nameEn?: string | null },
  language: Language
): string {
  if (language === 'vi') return region.name;
  if (typeof region.nameEn === 'string' && region.nameEn.trim().length > 0) {
    return region.nameEn;
  }
  return formatFallbackEnglishRegionName(region.name);
}
