import type {
  CompanyEmployeeBand,
  CompanyIndustry,
  DataSourceKind,
  GeocodePrecision,
  LayerKey,
  PoiCategory,
  RoadClass,
} from '@/types/market';

export type Language = 'vi' | 'en';

export interface TranslationDictionary {
  app: {
    name: string;
    pageTitle: string;
    subtitle: string;
    provinceLabel: string;
    resetView: string;
    lightMode: string;
    darkMode: string;
    loadingMap: string;
    loadingData: string;
    noData: string;
  };
  wemap: {
    fallbackBadge: string;
    fallbackNotice: string;
    liveBadge: string;
    dismiss: string;
  };
  layers: {
    title: string;
    subtitle: string;
    showAll: string;
    hideAll: string;
    items: Record<LayerKey, { label: string; description: string }>;
    populationModeLabel: string;
    mode2d: string;
    mode3d: string;
    metricLabel: string;
    metricDensity: string;
    metricPopulation: string;
    legendTitle: string;
    legendLow: string;
    legendHigh: string;
    units: {
      features: string;
      wards: string;
      segments: string;
      points: string;
      companies: string;
    };
  };
  dataSource: {
    label: string;
    all: string;
    official: string;
    mock: string;
    officialHint: string;
    mockHint: string;
  };
  search: {
    placeholder: string;
    noResults: string;
    clear: string;
    localGroupLabel: string;
    externalGroupLabel: string;
    searchingExternal: string;
    externalEmpty: string;
    entityTypes: {
      province: string;
      ward: string;
      company: string;
      poi: string;
      road: string;
    };
  };
  filters: {
    title: string;
    close: string;
    activeCount: string;
    reset: string;
    searchInput: string;
    wardLabel: string;
    allWards: string;
    poiCategories: string;
    companyIndustries: string;
    employeeBands: string;
    roadClasses: string;
    minPopulation: string;
    minDensity: string;
    dataSource: string;
  };
  drawer: {
    close: string;
    entityLabels: {
      province: string;
      ward: string;
      company: string;
      poi: string;
      road: string;
      place: string;
    };
    metrics: {
      area: string;
      wards: string;
      population: string;
      density: string;
      households: string;
      urbanization: string;
      avgIncome: string;
      roads: string;
      roadLength: string;
      pois: string;
      companies: string;
      taxCode: string;
      industry: string;
      legalType: string;
      mainIndustry: string;
      employeeBand: string;
      revenueBand: string;
      foundedYear: string;
      geocodePrecision: string;
      sourceRef: string;
      status: string;
      active: string;
      category: string;
      subCategory: string;
      brand: string;
      address: string;
      ward: string;
      roadClass: string;
      lanes: string;
      surface: string;
    };
    charts: {
      ageDistribution: string;
      genderRatio: string;
      poiBreakdown: string;
      companyIndustries: string;
      companyBands: string;
      topWards: string;
      male: string;
      female: string;
      under18: string;
      genZ: string;
      workingAge: string;
      above45: string;
    };
    actions: {
      filterByWard: string;
      zoomToEntity: string;
      askAi: string;
      routeHere: string;
    };
  };
  routing: {
    toggle: string;
    openTitle: string;
    closeTitle: string;
    routeHere: string;
    routeAtoB: string;
    routeToLogistics: string;
    routeToCompetitor: string;
    noOriginHint: string;
    offlineNotice: string;
  };
  site: {
    toggle: string;
    activeHint: string;
    title: string;
    scoreLabel: string;
    population3km: string;
    businessDensity: string;
    roadLength: string;
    pois: string;
    companies: string;
    competition: string;
    excludedTitle: string;
    excludedDesc: string;
    clear: string;
    ringLabels: {
      ring1: string;
      ring2: string;
      ring3: string;
    };
    reverseGeocodeLoading: string;
    reverseGeocodeFallback: string;
    addressLabel: string;
    nearestLogistics: string;
    nearestCompetitor: string;
    compareStart: string;
    compareExit: string;
    compareTitle: string;
    compareTabOverview: string;
    compareTabA: string;
    compareTabB: string;
    compareSlotA: string;
    compareSlotB: string;
    compareWaitingB: string;
    compareRepick: string;
    compareFocus: string;
    compareSwap: string;
    compareFitBoth: string;
    compareWinnerA: string;
    compareWinnerB: string;
    compareWinnerTie: string;
    compareDeltaLabel: string;
    compareMetricLabel: string;
    compareExcludedBadge: string;
    compareHintA: string;
    compareHintB: string;
    compareAnalyzeAi: string;
    panel: {
      radiusBadge: string;
      provinceFallback: string;
      ringBreakdownTitle: string;
      ringHeaders: {
        ring: string;
        population: string;
        companies: string;
        roads: string;
        logistics: string;
        retail: string;
      };
      ringShort: Record<1 | 2 | 3, string>;
      normalizedTitle: string;
      factors: {
        population: string;
        businessDensity: string;
        logistics: string;
        competition: string;
      };
      presetsTitle: string;
      resetWeights: string;
      presets: {
        default: string;
        o2o_showroom: string;
        last_mile_logistics: string;
      };
      weightsTitle: string;
      weightLabels: {
        population: string;
        businessDensity: string;
        logistics: string;
        competition: string;
      };
      findingsTitle: string;
      analyzeWithAi: string;
      roadUnit: string;
      segmentsLabel: string;
      densityUnit: string;
    };
  };
  ai: {
    buttonLabel: string;
    title: string;
    subtitle: string;
    promptPlaceholder: string;
    analyze: string;
    analyzing: string;
    close: string;
    fallbackBadge: string;
    liveBadge: string;
    contextSummary: string;
    emptyState: string;
    error: string;
  };
  roadClasses: Record<RoadClass, string>;
  poiCategories: Record<PoiCategory, string>;
  companyIndustries: Record<CompanyIndustry, string>;
  employeeBands: Record<CompanyEmployeeBand, string>;
  geocodePrecisions: Record<GeocodePrecision, string>;
  sourceBadges: Record<DataSourceKind, string>;
}

export const translations: Record<Language, TranslationDictionary> = {
  vi: {
    app: {
      name: 'AtlasIQ Market Research',
      pageTitle: 'AtlasIQ — Phân tích Thị trường GIS Thành phố Huế',
      subtitle: 'GIS 6 lớp trên nền WeMap GL JS',
      provinceLabel: 'Tỉnh/TP đang phân tích',
      resetView: 'Về toàn tỉnh',
      lightMode: 'Chế độ sáng',
      darkMode: 'Chế độ tối',
      loadingMap: 'Đang khởi tạo bản đồ WeMap...',
      loadingData: 'Đang tải dữ liệu 6 lớp...',
      noData: 'Chưa có dữ liệu',
    },
    wemap: {
      fallbackBadge: 'CartoDB Fallback',
      fallbackNotice:
        'Chưa cấu hình NEXT_PUBLIC_WEMAP_ACCESS_TOKEN. Bản đồ đang dùng nền CartoDB dự phòng và tìm kiếm cục bộ (0 lỗi 401).',
      liveBadge: 'WeMap Live',
      dismiss: 'Ẩn thông báo',
    },
    layers: {
      title: 'Lớp dữ liệu (6 lớp)',
      subtitle: 'Bật/tắt độc lập và đồng bộ theo style bản đồ',
      showAll: 'Hiện tất cả',
      hideAll: 'Ẩn tất cả',
      items: {
        provinceBoundary: {
          label: 'Ranh giới tỉnh/TP',
          description: 'Đường bao hành chính chính thức của khu vực nghiên cứu',
        },
        wardBoundaries: {
          label: 'Ranh giới phường/xã',
          description: '40 đơn vị hành chính cấp xã (21 Phường, 19 Xã)',
        },
        roads: {
          label: 'Mạng lưới giao thông',
          description: 'Tuyến trục chính, đường phố và ngõ nhánh chính thức từ OSM',
        },
        pois: {
          label: 'Điểm tiện ích & Logistics (POI)',
          description: 'Điểm OSM & logistics/bán lẻ xác minh chính thức theo 6 nhóm ngành',
        },
        wardPopulation: {
          label: 'Mật độ & dân số phường/xã',
          description: 'Bản đồ nền 2D Choropleth hoặc cột nổi 3D theo dân số/mật độ',
        },
        companies: {
          label: 'Hệ sinh thái doanh nghiệp',
          description: 'Doanh nghiệp chính thức phân loại theo ngành nghề & hồ sơ đăng ký',
        },
      },
      populationModeLabel: 'Hiển thị lớp dân số',
      mode2d: '2D Choropleth',
      mode3d: '3D Extrusion',
      metricLabel: 'Chỉ tiêu',
      metricDensity: 'Mật độ (người/km²)',
      metricPopulation: 'Tổng dân số',
      legendTitle: 'Chú giải bản đồ',
      legendLow: 'Thấp',
      legendHigh: 'Cao',
      units: {
        features: 'đối tượng',
        wards: 'phường/xã',
        segments: 'đoạn đường',
        points: 'điểm',
        companies: 'DN',
      },
    },
    dataSource: {
      label: 'Nguồn dữ liệu',
      all: 'Tất cả nguồn',
      official: 'Chính thức',
      mock: 'Dữ liệu mẫu',
      officialHint: 'Ranh giới hành chính & POI OSM chính thức',
      mockHint: 'Dữ liệu mô phỏng đúng schema, sẵn sàng thay 1:1',
    },
    search: {
      placeholder: 'Tìm phường/xã, đường, POI, doanh nghiệp...',
      noResults: 'Không tìm thấy kết quả phù hợp',
      clear: 'Xóa tìm kiếm',
      localGroupLabel: 'Dữ liệu 6 lớp TP. Huế',
      externalGroupLabel: 'Địa điểm & địa chỉ TP. Huế',
      searchingExternal: 'Đang tìm trên bản đồ Huế...',
      externalEmpty: 'Không tìm thấy địa điểm nào khác tại TP. Huế',
      entityTypes: {
        province: 'Tỉnh/TP',
        ward: 'Phường/Xã',
        company: 'Doanh nghiệp',
        poi: 'POI',
        road: 'Tuyến đường',
      },
    },
    filters: {
      title: 'Bộ lọc đa tiêu chí',
      close: 'Đóng bộ lọc',
      activeCount: 'tiêu chí đang bật',
      reset: 'Đặt lại',
      searchInput: 'Từ khóa lọc nhanh',
      wardLabel: 'Lọc theo phường/xã',
      allWards: 'Toàn bộ phường/xã',
      poiCategories: 'Nhóm POI',
      companyIndustries: 'Ngành nghề doanh nghiệp',
      employeeBands: 'Quy mô nhân sự',
      roadClasses: 'Cấp đường giao thông',
      minPopulation: 'Dân số tối thiểu',
      minDensity: 'Mật độ tối thiểu (người/km²)',
      dataSource: 'Nguồn dữ liệu',
    },
    drawer: {
      close: 'Đóng bảng chi tiết',
      entityLabels: {
        province: 'Tổng quan tỉnh/TP',
        ward: 'Phường / Xã / Đặc khu',
        company: 'Hồ sơ doanh nghiệp',
        poi: 'Điểm POI / Tiện ích',
        road: 'Đoạn tuyến giao thông',
        place: 'Địa điểm bản đồ',
      },
      metrics: {
        area: 'Diện tích',
        wards: 'Số phường/xã',
        population: 'Dân số',
        density: 'Mật độ dân số',
        households: 'Số hộ gia đình',
        urbanization: 'Tỷ lệ đô thị hóa',
        avgIncome: 'Thu nhập TB/tháng',
        roads: 'Số đoạn đường',
        roadLength: 'Tổng chiều dài đường',
        pois: 'Tổng số POI',
        companies: 'Tổng doanh nghiệp',
        taxCode: 'Mã số thuế',
        industry: 'Ngành nghề',
        legalType: 'Loại hình pháp lý',
        mainIndustry: 'Ngành chính (VSIC)',
        employeeBand: 'Quy mô nhân sự',
        revenueBand: 'Nhóm doanh thu',
        foundedYear: 'Năm thành lập',
        geocodePrecision: 'Độ chính xác tọa độ',
        sourceRef: 'Nguồn đối chiếu',
        status: 'Trạng thái',
        active: 'Đang hoạt động',
        category: 'Nhóm chính',
        subCategory: 'Phân loại phụ',
        brand: 'Thương hiệu',
        address: 'Địa chỉ',
        ward: 'Đơn vị hành chính',
        roadClass: 'Cấp đường',
        lanes: 'Số làn xe',
        surface: 'Mặt đường',
      },
      charts: {
        ageDistribution: 'Cơ cấu nhóm tuổi',
        genderRatio: 'Tỷ lệ giới tính',
        poiBreakdown: 'Phân bố POI theo nhóm',
        companyIndustries: 'Doanh nghiệp theo ngành',
        companyBands: 'Doanh nghiệp theo quy mô',
        topWards: 'Phường/xã đông dân nhất',
        male: 'Nam',
        female: 'Nữ',
        under18: 'Dưới 18',
        genZ: '18–25 (Gen Z)',
        workingAge: '26–45',
        above45: 'Trên 45',
      },
      actions: {
        filterByWard: 'Lọc dữ liệu trong phường/xã này',
        zoomToEntity: 'Phóng tới vị trí',
        askAi: 'Phân tích bằng AI',
        routeHere: 'Chỉ đường tới đây',
      },
    },
    routing: {
      toggle: 'Chỉ đường',
      openTitle: 'Mở bảng chỉ đường',
      closeTitle: 'Đóng bảng chỉ đường',
      routeHere: 'Chỉ đường tới đây',
      routeAtoB: 'Chỉ đường A → B',
      routeToLogistics: 'Tới Logistics gần nhất',
      routeToCompetitor: 'Tới đối thủ gần nhất',
      noOriginHint: 'Chưa có điểm xuất phát — hãy chọn điểm đi hoặc định vị GPS của bạn.',
      offlineNotice: 'Đang dùng định tuyến OSRM công cộng (chế độ không token, 0 lỗi 401).',
    },
    site: {
      toggle: 'Đánh giá vị trí',
      activeHint: 'Nhấp lên bản đồ để thả ghim phân tích 3 vòng đồng tâm (0–3 km)',
      title: 'Phân tích 3 vòng đồng tâm (0–3 km)',
      scoreLabel: 'Điểm tiềm năng',
      population3km: 'Dân số tiếp cận (3 km)',
      businessDensity: 'Mật độ doanh nghiệp',
      roadLength: 'Chiều dài đường tiếp cận',
      pois: 'Điểm POI hỗ trợ',
      companies: 'Doanh nghiệp trong vùng',
      competition: 'Cạnh tranh trực tiếp',
      excludedTitle: 'Khu vực bị loại trừ',
      excludedDesc: 'Dân số tiếp cận trong bán kính 3 km nhỏ hơn 5.000 người nên Điểm = 0.',
      clear: 'Xóa ghim',
      ringLabels: {
        ring1: 'Vòng 1 (0–1 km)',
        ring2: 'Vòng 2 (1–2 km)',
        ring3: 'Vòng 3 (2–3 km)',
      },
      reverseGeocodeLoading: 'Đang tra cứu địa chỉ...',
      reverseGeocodeFallback: 'Không lấy được địa chỉ chi tiết — hiển thị tọa độ',
      addressLabel: 'Địa chỉ',
      nearestLogistics: 'Logistics gần nhất',
      nearestCompetitor: 'Đối thủ gần nhất',
      compareStart: 'So sánh với vị trí B',
      compareExit: 'Thoát so sánh',
      compareTitle: 'So sánh vị trí A vs B',
      compareTabOverview: 'Tổng quan',
      compareTabA: 'Vị trí A',
      compareTabB: 'Vị trí B',
      compareSlotA: 'Vị trí A',
      compareSlotB: 'Vị trí B',
      compareWaitingB: 'Nhấp lên bản đồ để chọn Vị trí B',
      compareRepick: 'Chọn lại',
      compareFocus: 'Xem',
      compareSwap: 'Đổi A ↔ B',
      compareFitBoth: 'Xem cả 2',
      compareWinnerA: 'Vị trí A trội hơn',
      compareWinnerB: 'Vị trí B trội hơn',
      compareWinnerTie: 'Cân bằng',
      compareDeltaLabel: 'Chênh lệch (A−B)',
      compareMetricLabel: 'Chỉ số',
      compareExcludedBadge: 'Loại trừ',
      compareHintA: 'Nhấp bản đồ để chọn hoặc thay đổi Vị trí A',
      compareHintB: 'Nhấp bản đồ để chọn hoặc thay đổi Vị trí B',
      compareAnalyzeAi: 'So sánh bằng AI',
      panel: {
        radiusBadge: '0–3 km',
        provinceFallback: 'Toàn tỉnh',
        ringBreakdownTitle: 'Chi tiết theo 3 vòng đồng tâm',
        ringHeaders: {
          ring: 'Vòng',
          population: 'Dân số',
          companies: 'DN',
          roads: 'Đường',
          logistics: 'Log.',
          retail: 'Bán lẻ',
        },
        ringShort: {
          1: '0–1km',
          2: '1–2km',
          3: '2–3km',
        },
        normalizedTitle: 'Điểm chuẩn hóa [0–100]',
        factors: {
          population: 'Dân số (D)',
          businessDensity: 'Doanh nghiệp (B)',
          logistics: 'Logistics (L)',
          competition: 'Cạnh tranh (-C)',
        },
        presetsTitle: 'Kịch bản trọng số',
        resetWeights: 'Đặt lại',
        presets: {
          default: 'Cân bằng',
          o2o_showroom: 'Showroom O2O',
          last_mile_logistics: 'Logistics',
        },
        weightsTitle: 'Tùy chỉnh trọng số [0–1]',
        weightLabels: {
          population: 'Dân số tiếp cận (D)',
          businessDensity: 'Mật độ doanh nghiệp (B)',
          logistics: 'Hạ tầng Logistics (L)',
          competition: 'Phạt cạnh tranh bán lẻ (-C)',
        },
        findingsTitle: 'Nhận định định lượng',
        analyzeWithAi: 'Phân tích sâu bằng AI',
        roadUnit: 'km',
        segmentsLabel: 'đoạn',
        densityUnit: 'DN/km²',
      },
    },
    ai: {
      buttonLabel: 'Tư vấn AI',
      title: 'Chuyên gia Tư vấn Thị trường AI',
      subtitle: 'Phân tích tổng hợp từ cả 6 lớp dữ liệu & điểm vị trí 3 vòng',
      promptPlaceholder: 'VD: Đánh giá tiềm năng mở cửa hàng tiện lợi tại khu vực này...',
      analyze: 'Phân tích ngay',
      analyzing: 'Đang tổng hợp dữ liệu 6 lớp...',
      close: 'Đóng',
      fallbackBadge: 'Chế độ mô phỏng',
      liveBadge: 'Gemini Live',
      contextSummary: 'Ngữ cảnh dữ liệu gửi đi',
      emptyState: 'Nhập câu hỏi hoặc nhấn "Phân tích ngay" để nhận khuyến nghị chiến lược.',
      error: 'Không thể kết nối dịch vụ AI. Vui lòng thử lại.',
    },
    roadClasses: {
      arterial: 'Đường trục chính',
      street: 'Đường phố',
      alley: 'Ngõ / Hẻm',
    },
    poiCategories: {
      retail: 'Bán lẻ & Siêu thị',
      logistics: 'Kho vận & Bưu cục',
      fnb: 'Ẩm thực & Cà phê',
      education: 'Giáo dục',
      healthcare: 'Y tế & Nhà thuốc',
      tourism_service: 'Du lịch & Lưu trú',
    },
    companyIndustries: {
      manufacturing: 'Sản xuất & Công nghiệp',
      trade_retail: 'Thương mại & Bán lẻ',
      logistics_port: 'Logistics & Cảng biển',
      tourism_hospitality: 'Du lịch & Khách sạn',
      tech_services: 'Công nghệ & Dịch vụ số',
      construction_real_estate: 'Xây dựng & BĐS',
      agriculture_fishery: 'Nông nghiệp & Thủy sản',
    },
    employeeBands: {
      micro: 'Siêu nhỏ (< 10)',
      small: 'Nhỏ (10–49)',
      medium: 'Vừa (50–249)',
      large: 'Lớn (250+)',
    },
    geocodePrecisions: {
      exact: 'Chính xác (số nhà)',
      street: 'Cấp tuyến đường',
      industrial_zone: 'Khu / Cụm công nghiệp',
      ward: 'Tâm phường/xã',
    },
    sourceBadges: {
      official: 'Chính thức',
      mock: 'Mẫu',
    },
  },
  en: {
    app: {
      name: 'AtlasIQ Market Research',
      pageTitle: 'AtlasIQ — Hue City GIS Market Research',
      subtitle: '6-layer GIS powered by WeMap GL JS',
      provinceLabel: 'Active province',
      resetView: 'Reset province',
      lightMode: 'Light mode',
      darkMode: 'Dark mode',
      loadingMap: 'Initializing WeMap canvas...',
      loadingData: 'Loading 6 market layers...',
      noData: 'No data',
    },
    wemap: {
      fallbackBadge: 'CartoDB Fallback',
      fallbackNotice:
        'NEXT_PUBLIC_WEMAP_ACCESS_TOKEN is not set. Using CartoDB fallback basemap and local Fuse.js search (zero HTTP 401 errors).',
      liveBadge: 'WeMap Live',
      dismiss: 'Dismiss',
    },
    layers: {
      title: 'Data Layers (6)',
      subtitle: 'Toggle independently with automatic style.load re-hydration',
      showAll: 'Show all',
      hideAll: 'Hide all',
      items: {
        provinceBoundary: {
          label: 'Province Boundary',
          description: 'Official outer boundary of the active province',
        },
        wardBoundaries: {
          label: 'Ward Boundaries',
          description: '40 official wards and communes (21 Wards, 19 Communes)',
        },
        roads: {
          label: 'Road Network',
          description: 'Official OSM arterial, street, and alley segments',
        },
        pois: {
          label: 'POIs & Logistics',
          description: 'Official OSM & verified logistics/retail POIs across 6 categories',
        },
        wardPopulation: {
          label: 'Ward Population',
          description: '2D Choropleth or 3D extrusion by density/population',
        },
        companies: {
          label: 'Companies Ecosystem',
          description: 'Official active businesses by industry & registry metadata',
        },
      },
      populationModeLabel: 'Population render mode',
      mode2d: '2D Choropleth',
      mode3d: '3D Extrusion',
      metricLabel: 'Metric',
      metricDensity: 'Density (ppl/km²)',
      metricPopulation: 'Population',
      legendTitle: 'Map Legend',
      legendLow: 'Low',
      legendHigh: 'High',
      units: {
        features: 'features',
        wards: 'wards',
        segments: 'segments',
        points: 'points',
        companies: 'firms',
      },
    },
    dataSource: {
      label: 'Data source',
      all: 'All sources',
      official: 'Official',
      mock: 'Mock',
      officialHint: 'Official administrative boundaries & OSM POIs',
      mockHint: 'Schema-matched mock records ready for 1:1 swap',
    },
    search: {
      placeholder: 'Search wards, roads, POIs, companies...',
      noResults: 'No matching entities found',
      clear: 'Clear search',
      localGroupLabel: 'Hue 6-Layer Data',
      externalGroupLabel: 'Hue Map Places & Addresses',
      searchingExternal: 'Searching Hue map...',
      externalEmpty: 'No additional places found in Hue City',
      entityTypes: {
        province: 'Province',
        ward: 'Ward',
        company: 'Company',
        poi: 'POI',
        road: 'Road',
      },
    },
    filters: {
      title: 'Multi-Criteria Filters',
      close: 'Close filters',
      activeCount: 'active filters',
      reset: 'Reset',
      searchInput: 'Quick keyword filter',
      wardLabel: 'Filter by ward',
      allWards: 'All wards',
      poiCategories: 'POI categories',
      companyIndustries: 'Company industries',
      employeeBands: 'Employee bands',
      roadClasses: 'Road classes',
      minPopulation: 'Min population',
      minDensity: 'Min density (ppl/km²)',
      dataSource: 'Data source',
    },
    drawer: {
      close: 'Close detail drawer',
      entityLabels: {
        province: 'Province Overview',
        ward: 'Ward / Commune / Special Zone',
        company: 'Company Profile',
        poi: 'Point of Interest',
        road: 'Road Segment',
        place: 'Map Place',
      },
      metrics: {
        area: 'Area',
        wards: 'Ward count',
        population: 'Population',
        density: 'Density',
        households: 'Households',
        urbanization: 'Urbanization',
        avgIncome: 'Avg monthly income',
        roads: 'Road segments',
        roadLength: 'Total road length',
        pois: 'Total POIs',
        companies: 'Total companies',
        taxCode: 'Tax code',
        industry: 'Industry',
        legalType: 'Legal type',
        mainIndustry: 'Main industry (VSIC)',
        employeeBand: 'Employee band',
        revenueBand: 'Revenue band',
        foundedYear: 'Founded',
        geocodePrecision: 'Geocode precision',
        sourceRef: 'Source reference',
        status: 'Status',
        active: 'Active',
        category: 'Category',
        subCategory: 'Sub-category',
        brand: 'Brand',
        address: 'Address',
        ward: 'Ward',
        roadClass: 'Road class',
        lanes: 'Lanes',
        surface: 'Surface',
      },
      charts: {
        ageDistribution: 'Age distribution',
        genderRatio: 'Gender ratio',
        poiBreakdown: 'POIs by category',
        companyIndustries: 'Companies by industry',
        companyBands: 'Companies by size',
        topWards: 'Top wards by population',
        male: 'Male',
        female: 'Female',
        under18: 'Under 18',
        genZ: '18–25 (Gen Z)',
        workingAge: '26–45',
        above45: 'Above 45',
      },
      actions: {
        filterByWard: 'Filter by this ward',
        zoomToEntity: 'Zoom to location',
        askAi: 'Ask AI Consultant',
        routeHere: 'Route here',
      },
    },
    routing: {
      toggle: 'Routing',
      openTitle: 'Open routing panel',
      closeTitle: 'Close routing panel',
      routeHere: 'Route here',
      routeAtoB: 'Route A → B',
      routeToLogistics: 'Nearest logistics',
      routeToCompetitor: 'Nearest competitor',
      noOriginHint: 'No origin set yet — pick a start point or locate yourself.',
      offlineNotice: 'Using public OSRM routing fallback (tokenless mode, zero 401 errors).',
    },
    site: {
      toggle: 'Site Scoring',
      activeHint: 'Click on the map to drop a 3-concentric-ring pin (0–3 km)',
      title: '3-Concentric-Ring Analysis (0–3 km)',
      scoreLabel: 'Composite Score',
      population3km: 'Reachable population (3 km)',
      businessDensity: 'Business density',
      roadLength: 'Road accessibility',
      pois: 'Supportive POIs',
      companies: 'Companies in zone',
      competition: 'Direct competition',
      excludedTitle: 'Excluded area',
      excludedDesc: 'Reachable population within 3 km is below 5,000, so Score = 0.',
      clear: 'Clear pin',
      ringLabels: {
        ring1: 'Ring 1 (0–1 km)',
        ring2: 'Ring 2 (1–2 km)',
        ring3: 'Ring 3 (2–3 km)',
      },
      reverseGeocodeLoading: 'Resolving address...',
      reverseGeocodeFallback: 'Detailed address unavailable — showing coordinates',
      addressLabel: 'Address',
      nearestLogistics: 'Nearest logistics',
      nearestCompetitor: 'Nearest competitor',
      compareStart: 'Compare with Site B',
      compareExit: 'Exit compare',
      compareTitle: 'Compare Site A vs B',
      compareTabOverview: 'Overview',
      compareTabA: 'Site A',
      compareTabB: 'Site B',
      compareSlotA: 'Site A',
      compareSlotB: 'Site B',
      compareWaitingB: 'Click the map to place Site B',
      compareRepick: 'Re-pick',
      compareFocus: 'Focus',
      compareSwap: 'Swap A ↔ B',
      compareFitBoth: 'Fit both',
      compareWinnerA: 'Site A leads',
      compareWinnerB: 'Site B leads',
      compareWinnerTie: 'Tie',
      compareDeltaLabel: 'Delta (A−B)',
      compareMetricLabel: 'Metric',
      compareExcludedBadge: 'Excluded',
      compareHintA: 'Click map to place or update Site A',
      compareHintB: 'Click map to place or update Site B',
      compareAnalyzeAi: 'Compare with AI',
      panel: {
        radiusBadge: '0–3 km',
        provinceFallback: 'Province',
        ringBreakdownTitle: '3-Concentric-Ring Breakdown',
        ringHeaders: {
          ring: 'Ring',
          population: 'Pop',
          companies: 'Firms',
          roads: 'Roads',
          logistics: 'Log.',
          retail: 'Retail',
        },
        ringShort: {
          1: '0–1km',
          2: '1–2km',
          3: '2–3km',
        },
        normalizedTitle: 'Normalized Factors [0–100]',
        factors: {
          population: 'Population (D)',
          businessDensity: 'Business (B)',
          logistics: 'Logistics (L)',
          competition: 'Competition (-C)',
        },
        presetsTitle: 'Weight Presets',
        resetWeights: 'Reset',
        presets: {
          default: 'Balanced',
          o2o_showroom: 'O2O Showroom',
          last_mile_logistics: 'Logistics',
        },
        weightsTitle: 'Custom Weights [0–1]',
        weightLabels: {
          population: 'Reachable Population (D)',
          businessDensity: 'Business Density (B)',
          logistics: 'Logistics Access (L)',
          competition: 'Retail Competition Penalty (-C)',
        },
        findingsTitle: 'Quantitative Findings',
        analyzeWithAi: 'Deep Dive with AI',
        roadUnit: 'km',
        segmentsLabel: 'seg',
        densityUnit: 'firms/km²',
      },
    },
    ai: {
      buttonLabel: 'AI Consultant',
      title: 'AI Market Research Consultant',
      subtitle: 'Grounded in all 6 active layers & 3-ring site scoring',
      promptPlaceholder: 'e.g., Evaluate convenience store potential at this location...',
      analyze: 'Analyze now',
      analyzing: 'Synthesizing 6-layer evidence...',
      close: 'Close',
      fallbackBadge: 'Mock Mode',
      liveBadge: 'Gemini Live',
      contextSummary: 'Grounded context payload',
      emptyState: 'Enter a question or click "Analyze now" for grounded recommendations.',
      error: 'Unable to reach AI service. Please try again.',
    },
    roadClasses: {
      arterial: 'Arterial',
      street: 'Street',
      alley: 'Alley',
    },
    poiCategories: {
      retail: 'Retail & Supermarkets',
      logistics: 'Logistics & Post',
      fnb: 'F&B & Coffee',
      education: 'Education',
      healthcare: 'Healthcare & Pharmacy',
      tourism_service: 'Tourism & Hospitality',
    },
    companyIndustries: {
      manufacturing: 'Manufacturing',
      trade_retail: 'Trade & Retail',
      logistics_port: 'Logistics & Port',
      tourism_hospitality: 'Tourism & Hospitality',
      tech_services: 'Tech & Digital Services',
      construction_real_estate: 'Construction & Real Estate',
      agriculture_fishery: 'Agriculture & Fishery',
    },
    employeeBands: {
      micro: 'Micro (< 10)',
      small: 'Small (10–49)',
      medium: 'Medium (50–249)',
      large: 'Large (250+)',
    },
    geocodePrecisions: {
      exact: 'Exact (street address)',
      street: 'Street level',
      industrial_zone: 'Industrial zone',
      ward: 'Ward centroid',
    },
    sourceBadges: {
      official: 'Official',
      mock: 'Mock',
    },
  },
};
