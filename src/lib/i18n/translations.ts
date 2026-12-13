export type Language = 'vi' | 'en';

export interface TranslationDictionary {
  nav: {
    title: string;
    badge: string;
    subtitle: string;
    aiConsultant: string;
    langSwitch: string;
    themeSwitch: string;
    toggleTheme: string;
  };
  search: {
    placeholder: string;
    noResults: string;
    quickAccess: string;
  };
  layers: {
    panelTitle: string;
    boundary: string;
    demographics: string;
    ecommerce: string;
    pois: string;
    memberPrefix: string;
  };
  filters: {
    buttonLabel: string;
    title: string;
    reset: string;
    minEbi: string;
    maxEbi: string;
    minPopulation: string;
    minIncome: string;
    maxIncome: string;
    categories: string;
    activeNotice: string;
    matchCount: string;
    emptyTitle: string;
    emptyHint: string;
    matchedRegions: string;
  };
  compare: {
    buttonLabel: string;
    title: string;
    slotA: string;
    slotB: string;
    selectPlaceholder: string;
    clickMapHint: string;
    swap: string;
    clear: string;
    exit: string;
    duplicateWarning: string;
    levelMismatchWarning: string;
    leaderBadge: string;
    tieLabel: string;
    topCategories: string;
  };
  ecommerceMetrics: {
    label: string;
    ebiScore: string;
    avgMonthlyIncome: string;
    totalRetailSales: string;
    noData: string;
  };
  siteSelection: {
    buttonLabel: string;
    title: string;
    evaluationTitle: string;
    radiusLabel: string;
    suitabilityScore: string;
    estPopulation: string;
    competitorPois: string;
    demographicFit: string;
    ebiFit: string;
    logisticsFit: string;
    clickPrompt: string;
    analyzeWithAi: string;
    close: string;
  };
  drawer: {
    population: string;
    density: string;
    densityUnit: string;
    ebiScore: string;
    ebiRank: string;
    ebiSubIndicesTitle: string;
    ebiSubHumanResourcesInfra: string;
    ebiSubB2c: string;
    ebiSubB2b: string;
    onlineGrowth: string;
    avgIncome: string;
    orderVolume: string;
    areaKm2: string;
    estimatedWeightedBadge: string;
    wardNoFabricationTitle: string;
    wardNoFabricationNotice: string;
    inspectParentProvince: string;
    localPoisTitle: string;
    zeroLocalPois: string;
    parentProvinceLabel: string;
    askAi: string;
    chartsTitle: string;
    channelsTitle: string;
    close: string;
    levelCountry: string;
    levelProvince: string;
    levelWard: string;
  };
  charts: {
    ageGroups: {
      under18: string;
      age18_24: string;
      age25_34: string;
      age35_50: string;
      above50: string;
    };
    channels: {
      shopee: string;
      tiktok: string;
      lazada: string;
      others: string;
    };
    ageTitle: string;
    channelTitle: string;
    populationShare: string;
  };
  legend: {
    titleEbi: string;
    titleDemographics: string;
    low: string;
    medium: string;
    high: string;
    warehouse: string;
    mall: string;
  };
  aiDialog: {
    title: string;
    subtitle: string;
    currentRegion: string;
    nationalName: string;
    noRegionSelected: string;
    selectPrompt: string;
    systemContextTitle: string;
    population: string;
    density: string;
    ebiScore: string;
    avgIncome: string;
    avgOrderValue: string;
    logisticsPois: string;
    retailPois: string;
    noData: string;
    provenanceOfficial: string;
    provenanceEstimated: string;
    provenanceEstimatedWeighted: string;
    provenanceMissing: string;
    tierCountry: string;
    tierProvince: string;
    tierWard: string;
    ebiRank: string;
    ebiSubHumanResourcesInfra: string;
    ebiSubB2c: string;
    ebiSubB2b: string;
    scenarioSectionTitle: string;
    scenarios: {
      o2o_showroom: {
        title: string;
        description: string;
        badge: string;
      };
      sme_retail: {
        title: string;
        description: string;
        badge: string;
      };
      last_mile_logistics: {
        title: string;
        description: string;
        badge: string;
      };
    };
    siteSectionTitle: string;
    siteAttachToggle: string;
    siteDetachToggle: string;
    siteOutOfRegionNote: string;
    siteExclusionBadge: string;
    siteScoreLabel: string;
    sitePopulationLabel: string;
    siteLogisticsLabel: string;
    siteCompetitorsLabel: string;
    requestAnalysis: string;
    regenerateAnalysis: string;
    analyzing: string;
    reasoningStatus: string;
    stopGeneration: string;
    stoppedNotice: string;
    copyReport: string;
    copiedReport: string;
    strategicReport: string;
    readyPrompt: string;
    fallbackModelTag: string;
    fallbackModelTooltip: string;
    fallbackBanners: {
      offline: string;
      unconfigured: string;
      timeout: string;
      rate_limited: string;
      service_error: string;
    };
    retryLiveAi: string;
    fallbackFollowUpDisabled: string;
    followUpTitle: string;
    suggestedQuestionsTitle: string;
    suggestedQuestions: {
      o2o_showroom: string[];
      sme_retail: string[];
      last_mile_logistics: string[];
    };
    followUpPlaceholder: string;
    followUpSend: string;
    followUpRemaining: string;
    followUpLimitReached: string;
    followUpTooLong: string;
    followUpRetry: string;
    errorTitle: string;
    errorMessage: string;
    close: string;
    mockControls: {
      badge: string;
      title: string;
      hide: string;
      shortcutHint: string;
      appliesToBothHint: string;
      outcomes: {
        success: string;
        model_failover: string;
        service_error: string;
        rate_limited: string;
        unconfigured: string;
        timeout: string;
      };
    };
  };
  map: {
    loading: string;
  };
}

export const translations: Record<Language, TranslationDictionary> = {
  vi: {
    nav: {
      title: 'Bản Đồ Số TMĐT',
      badge: 'Bản Đồ Số GIS',
      subtitle: 'Phân tích thị trường thương mại điện tử & hành vi khách hàng trên nền bản đồ số',
      aiConsultant: 'Cố vấn AI',
      langSwitch: 'Chuyển đổi ngôn ngữ',
      themeSwitch: 'Giao diện Sáng / Tối',
      toggleTheme: 'Chuyển chế độ giao diện',
    },
    search: {
      placeholder: 'Tìm kiếm 34 tỉnh thành, 3.321 phường xã...',
      noResults: 'Không tìm thấy địa điểm phù hợp',
      quickAccess: 'Địa điểm truy cập nhanh',
    },
    layers: {
      panelTitle: 'Lớp Dữ Liệu Bản Đồ',
      boundary: 'Ranh giới hành chính',
      demographics: 'Dân số & Nhân khẩu học',
      ecommerce: 'Sức mua & Chỉ số EBI',
      pois: 'Kho bãi & Điểm bán lẻ',
      memberPrefix: 'TV',
    },
    filters: {
      buttonLabel: 'Bộ lọc',
      title: 'Tiêu Chí Lọc Thị Trường',
      reset: 'Đặt lại bộ lọc',
      minEbi: 'EBI tối thiểu',
      maxEbi: 'EBI tối đa',
      minPopulation: 'Dân số tối thiểu',
      minIncome: 'Thu nhập tối thiểu (triệu/tháng)',
      maxIncome: 'Thu nhập tối đa (triệu/tháng)',
      categories: 'Ngành hàng tiềm năng',
      activeNotice: 'Đang áp dụng bộ lọc',
      matchCount: '{matched} / {total} khu vực phù hợp',
      emptyTitle: 'Không có khu vực nào phù hợp',
      emptyHint: 'Hãy nới lỏng ngưỡng EBI, thu nhập hoặc chọn thêm ngành hàng.',
      matchedRegions: 'Khu vực phù hợp',
    },
    compare: {
      buttonLabel: 'So sánh',
      title: 'So Sánh Hai Khu Vực',
      slotA: 'Khu vực A',
      slotB: 'Khu vực B',
      selectPlaceholder: 'Chọn khu vực...',
      clickMapHint: 'Nhấp trực tiếp trên bản đồ hoặc chọn từ danh sách',
      swap: 'Đổi A ↔ B',
      clear: 'Xóa',
      exit: 'Thoát so sánh',
      duplicateWarning: 'Vui lòng chọn hai khu vực khác nhau để so sánh.',
      levelMismatchWarning: 'Lưu ý: Hai khu vực khác cấp hành chính — số liệu có thể chênh lệch theo quy mô.',
      leaderBadge: 'Dẫn đầu',
      tieLabel: 'Ngang bằng',
      topCategories: 'Ngành hàng tiềm năng',
    },
    ecommerceMetrics: {
      label: 'Chỉ số hiển thị',
      ebiScore: 'Chỉ số TMĐT (EBI)',
      avgMonthlyIncome: 'Thu nhập TB/người/tháng',
      totalRetailSales: 'Tổng mức bán lẻ HH & DV',
      noData: 'Chưa có dữ liệu',
    },
    siteSelection: {
      buttonLabel: 'Chọn vị trí',
      title: 'Công Cụ Đánh Giá Vị Trí',
      evaluationTitle: 'Đánh giá vị trí (Bán kính {radius}km)',
      radiusLabel: 'Bán kính phân tích vùng đệm',
      suitabilityScore: 'Điểm số phù hợp:',
      estPopulation: 'Dân số ước tính:',
      competitorPois: 'Điểm kho/cửa hàng:',
      demographicFit: 'Độ phù hợp nhân khẩu:',
      ebiFit: 'Sức mua thị trường (EBI):',
      logisticsFit: 'Thuận lợi giao vận:',
      clickPrompt: 'Nhấp chuột vào một vị trí trên bản đồ để đánh giá điểm đặt mới.',
      analyzeWithAi: 'Phân tích với Cố Vấn AI',
      close: 'Đóng',
    },
    drawer: {
      population: 'Dân số',
      density: 'Mật độ',
      densityUnit: 'người/km²',
      ebiScore: 'Điểm số EBI',
      ebiRank: 'Xếp hạng EBI 2026',
      ebiSubIndicesTitle: 'Chỉ số thành phần EBI 2026',
      ebiSubHumanResourcesInfra: 'Hạ tầng & Nhân lực',
      ebiSubB2c: 'B2C',
      ebiSubB2b: 'B2B',
      onlineGrowth: 'Tăng trưởng online',
      avgIncome: 'Thu nhập bình quân',
      orderVolume: 'Sản lượng đơn hàng',
      areaKm2: 'Diện tích',
      estimatedWeightedBadge: 'Ước lượng (63→34)',
      wardNoFabricationTitle: 'Minh bạch dữ liệu cấp Phường / Xã / Đặc khu',
      wardNoFabricationNotice:
        'Các chỉ số thống kê chính thức (GSO 2025 & VECOM EBI 2026) chỉ được công bố ở cấp Toàn quốc và 34 Tỉnh/Thành phố, không giả lập hoặc nội suy xuống cấp Phường/Xã. Bạn có thể xem diện tích, hạ tầng POI thực tế tại địa bàn hoặc chuyển lên Tỉnh/Thành chủ quản.',
      inspectParentProvince: 'Xem thống kê cấp Tỉnh/Thành chủ quản',
      localPoisTitle: 'Hạ tầng Logistics & Bán lẻ thực tế tại địa bàn',
      zeroLocalPois: '0 điểm POI được ghi nhận trên OSM trong ranh giới phường/xã này',
      parentProvinceLabel: 'Trực thuộc',
      askAi: 'Hỏi AI Cố Vấn về khu vực này',
      chartsTitle: 'Cơ cấu Độ tuổi & Nhân khẩu',
      channelsTitle: 'Tỷ trọng Kênh mua sắm trực tuyến',
      close: 'Đóng chi tiết',
      levelCountry: 'Toàn quốc',
      levelProvince: 'Tỉnh / Thành phố',
      levelWard: 'Phường / Xã / Đặc khu',
    },
    charts: {
      ageGroups: {
        under18: 'Dưới 18',
        age18_24: '18 - 24',
        age25_34: '25 - 34',
        age35_50: '35 - 50',
        above50: 'Trên 50',
      },
      channels: {
        shopee: 'Shopee',
        tiktok: 'TikTok Shop',
        lazada: 'Lazada',
        others: 'Kênh khác',
      },
      ageTitle: 'Phân bổ độ tuổi khách hàng',
      channelTitle: 'Thị phần sàn TMĐT',
      populationShare: 'Tỷ lệ (%)',
    },
    legend: {
      titleEbi: 'Chỉ số Sức Mua & EBI',
      titleDemographics: 'Mật độ Dân cư (người/km²)',
      low: 'Thấp',
      medium: 'Trung bình',
      high: 'Cao / Rất cao',
      warehouse: 'Kho / Bưu cục',
      mall: 'TTTM / Siêu thị',
    },
    aiDialog: {
      title: 'Cố Vấn Chiến Lược AI TMĐT',
      subtitle: 'Gemini 4 Hydrogen & Dự phòng • Khung Nhu cầu – Mong muốn – Sức cầu – Hành vi',
      currentRegion: 'Khu vực mục tiêu',
      nationalName: 'Việt Nam (Toàn quốc)',
      noRegionSelected: 'Chưa chọn khu vực cụ thể trên bản đồ (đang dùng tổng quan toàn quốc)',
      selectPrompt: 'Mẹo: Chọn một Tỉnh/Thành hoặc Phường/Xã trên bản đồ để nhận phân tích địa phương chi tiết hơn.',
      systemContextTitle: 'Ngữ cảnh dữ liệu 4 lớp',
      population: 'Dân số',
      density: 'Mật độ',
      ebiScore: 'Chỉ số EBI',
      avgIncome: 'Thu nhập TB/tháng',
      avgOrderValue: 'Giá trị đơn TB (AOV)',
      logisticsPois: 'Hạ tầng Logistics',
      retailPois: 'Điểm bán lẻ cạnh tranh',
      noData: 'Chưa có dữ liệu',
      provenanceOfficial: 'Chính thức',
      provenanceEstimated: 'Ước tính',
      provenanceEstimatedWeighted: 'Ước lượng (63→34)',
      provenanceMissing: 'Thiếu dữ liệu',
      tierCountry: 'Cấp Quốc gia',
      tierProvince: 'Tỉnh / Thành phố',
      tierWard: 'Phường / Xã / Đặc khu',
      ebiRank: 'Xếp hạng EBI 2026',
      ebiSubHumanResourcesInfra: 'Hạ tầng & Nhân lực',
      ebiSubB2c: 'B2C',
      ebiSubB2b: 'B2B',
      scenarioSectionTitle: 'Chọn kịch bản kinh doanh mục tiêu',
      scenarios: {
        o2o_showroom: {
          title: 'Showroom O2O / Trạm giao nhanh',
          description: 'Tập trung chỉ số EBI, AOV, đơn hàng online & trải nghiệm đa kênh.',
          badge: 'Mặc định',
        },
        sme_retail: {
          title: 'Chuỗi bán lẻ SME (Mỹ phẩm, Thời trang, FMCG)',
          description: 'Ưu tiên nhân khẩu trẻ (Gen Z), thu nhập & mật độ cạnh tranh.',
          badge: 'Bán lẻ',
        },
        last_mile_logistics: {
          title: 'Vận hành Logistics chặng cuối / Bưu cục',
          description: 'Đối chiếu mật độ đơn hàng với vùng trũng bưu cục & kho trung chuyển.',
          badge: 'Logistics',
        },
      },
      siteSectionTitle: 'Điểm Đánh Giá Vị Trí Vòng Đồng Tâm (0–3km)',
      siteAttachToggle: 'Đang đính kèm vào báo cáo AI',
      siteDetachToggle: 'Đính kèm đánh giá vị trí',
      siteOutOfRegionNote: 'Điểm đánh giá nằm ngoài khu vực đang chọn nên mặc định tách rời. Bạn có thể bật lại nếu muốn tham chiếu.',
      siteExclusionBadge: 'Ngưỡng loại trừ (< 5.000 dân / Điểm = 0)',
      siteScoreLabel: 'Điểm phù hợp',
      sitePopulationLabel: 'Dân số 3km',
      siteLogisticsLabel: 'Kho/Bưu cục 3km',
      siteCompetitorsLabel: 'Đối thủ bán lẻ 3km',
      requestAnalysis: 'Tạo Báo Cáo Chiến Lược',
      regenerateAnalysis: 'Tạo lại báo cáo',
      analyzing: 'Đang tổng hợp dữ liệu 4 lớp...',
      reasoningStatus: 'Đang suy luận chiến lược...',
      stopGeneration: 'Dừng tạo',
      stoppedNotice: 'Đã dừng tạo báo cáo. Nội dung hiện tại được giữ nguyên.',
      copyReport: 'Sao chép báo cáo',
      copiedReport: 'Đã sao chép',
      strategicReport: 'Báo Cáo Khuyến Nghị Chiến Lược',
      readyPrompt: 'Kiểm tra ngữ cảnh dữ liệu bên trên và nhấn "Tạo Báo Cáo Chiến Lược" để AI phân tích.',
      fallbackModelTag: 'Dự phòng',
      fallbackModelTooltip: 'Tự động chuyển dự phòng từ {primary} để đảm bảo phản hồi liên tục',
      fallbackBanners: {
        offline: 'Trình duyệt đang ngoại tuyến — đang hiển thị báo cáo dự phòng từ dữ liệu thực tế.',
        unconfigured: 'Chưa cấu hình khóa AI trực tuyến — đang hiển thị báo cáo dự phòng từ dữ liệu thực tế.',
        timeout: 'Quá thời gian phản hồi AI — đã chuyển sang báo cáo dự phòng để không gián đoạn quyết định.',
        rate_limited: 'Đã đạt giới hạn 5 yêu cầu/phút. Vui lòng thử lại sau {seconds}s. Đang hiển thị báo cáo dự phòng.',
        service_error: 'Dịch vụ AI tạm thời gián đoạn — đang hiển thị báo cáo dự phòng tính toán từ dữ liệu khu vực.',
      },
      retryLiveAi: 'Thử lại AI trực tiếp',
      fallbackFollowUpDisabled: 'Hỏi đáp nối tiếp tạm khóa ở chế độ dự phòng. Nhấn "Thử lại AI trực tiếp" để kích hoạt lại.',
      followUpTitle: 'Hỏi đáp nối tiếp theo ngữ cảnh',
      suggestedQuestionsTitle: 'Câu hỏi gợi ý cho kịch bản này',
      suggestedQuestions: {
        o2o_showroom: [
          'Phân khúc giá và ngành hàng nào phù hợp nhất để trưng bày tại showroom O2O khu vực này?',
          'Cần tối ưu bán kính giao nhanh 2 giờ và điểm nhận hàng như thế nào với hạ tầng hiện tại?',
          'Những rủi ro lớn nhất cần kiểm chứng khi khảo sát thực địa cho mô hình O2O ở đây là gì?',
        ],
        sme_retail: [
          'Mức giá bán lẻ nào phù hợp với nhóm khách hàng Gen Z và độ tuổi lao động tại khu vực này?',
          'Rủi ro cạnh tranh lớn nhất khi mở cửa hàng bán lẻ SME ở đây là gì?',
          'Nên định vị danh mục Mỹ phẩm, Thời trang hay FMCG để tối ưu biên lợi nhuận tại địa bàn này?',
        ],
        last_mile_logistics: [
          'Khu vực này đang thừa hay thiếu điểm bưu cục/kho trung chuyển so với nhu cầu đơn hàng?',
          'Quy mô điểm gửi hàng/trạm trung chuyển đề xuất và bán kính phục vụ tối ưu là bao nhiêu km?',
          'Cần khảo sát thực địa những yếu tố giao thông, giờ cấm tải và mặt bằng nào trước khi thuê kho?',
        ],
      },
      followUpPlaceholder: 'Đặt câu hỏi tiếp theo về khu vực này (tối đa 500 ký tự)...',
      followUpSend: 'Gửi câu hỏi',
      followUpRemaining: 'Còn {count}/10 lượt hỏi đáp',
      followUpLimitReached: 'Đã đạt giới hạn tối đa 10 lượt hỏi đáp cho phiên tư vấn này.',
      followUpTooLong: 'Câu hỏi vượt quá giới hạn 500 ký tự ({length}/500). Vui lòng rút gọn.',
      followUpRetry: 'Thử gửi lại',
      errorTitle: 'Thông báo kết nối',
      errorMessage: 'Không thể hoàn tất yêu cầu AI. Dữ liệu trước đó vẫn được giữ nguyên.',
      close: 'Đóng',
      mockControls: {
        badge: 'MOCK AI · AI_MODE=mock',
        title: 'Kiểm thử kết quả & Fallback AI',
        hide: 'Ẩn',
        shortcutHint: 'Ctrl+Shift+M / ?aiDebug=1',
        appliesToBothHint:
          'Áp dụng cho cả báo cáo chính và câu hỏi nối tiếp (bỏ qua giới hạn 5 req/phút).',
        outcomes: {
          success: 'Thành công (Mock AI)',
          model_failover: 'Model Failover (Dự phòng)',
          service_error: 'Lỗi 503 (Service Error)',
          rate_limited: 'Quá tải 429 (Rate Limit)',
          unconfigured: 'Thiếu Key (Unconfigured)',
          timeout: 'Timeout (~2.5s)',
        },
      },
    },
    map: {
      loading: 'Đang khởi tạo bản đồ số MapLibre GL...',
    },
  },
  en: {
    nav: {
      title: 'VN E-Commerce GIS',
      badge: 'Digital Maps GIS',
      subtitle: 'Spatial e-commerce market & consumer analytics powered by digital maps',
      aiConsultant: 'AI Consultant',
      langSwitch: 'Switch language',
      themeSwitch: 'Light / Dark mode',
      toggleTheme: 'Toggle theme mode',
    },
    search: {
      placeholder: 'Search 34 provinces, 3,321 wards...',
      noResults: 'No matching location found',
      quickAccess: 'Quick Access Locations',
    },
    layers: {
      panelTitle: 'Map Data Layers',
      boundary: 'Administrative Boundaries',
      demographics: 'Demographics & Population',
      ecommerce: 'Purchasing Power & EBI Score',
      pois: 'Warehouses & Retail POIs',
      memberPrefix: 'M',
    },
    filters: {
      buttonLabel: 'Filters',
      title: 'Market Filter Criteria',
      reset: 'Reset Filters',
      minEbi: 'Min EBI Score',
      maxEbi: 'Max EBI Score',
      minPopulation: 'Minimum Population',
      minIncome: 'Min Monthly Income (M VND)',
      maxIncome: 'Max Monthly Income (M VND)',
      categories: 'Potential Product Categories',
      activeNotice: 'Filters are active',
      matchCount: '{matched} / {total} regions match',
      emptyTitle: 'No matching regions found',
      emptyHint: 'Try relaxing your EBI, income, or category filter criteria.',
      matchedRegions: 'Matched Regions',
    },
    compare: {
      buttonLabel: 'Compare',
      title: 'Two-Region Comparison',
      slotA: 'Region A',
      slotB: 'Region B',
      selectPlaceholder: 'Select a region...',
      clickMapHint: 'Click a region on the map or pick from the selector',
      swap: 'Swap A ↔ B',
      clear: 'Clear',
      exit: 'Exit Compare',
      duplicateWarning: 'Please select two distinct regions to compare.',
      levelMismatchWarning: 'Note: Selected regions are at different administrative levels — scale may differ.',
      leaderBadge: 'Leads',
      tieLabel: 'Tie',
      topCategories: 'Top Online Categories',
    },
    ecommerceMetrics: {
      label: 'Active Metric',
      ebiScore: 'E-Commerce Index (EBI)',
      avgMonthlyIncome: 'Avg. Monthly Income',
      totalRetailSales: 'Total Retail Sales',
      noData: 'No data',
    },
    siteSelection: {
      buttonLabel: 'Site Select',
      title: 'Site Selection & Buffer Tool',
      evaluationTitle: 'Site Evaluation (Radius = {radius}km)',
      radiusLabel: 'Analysis Buffer Radius',
      suitabilityScore: 'Suitability Score:',
      estPopulation: 'Est. Population:',
      competitorPois: 'Nearby Warehouses/Hubs:',
      demographicFit: 'Demographic Fit:',
      ebiFit: 'Purchasing Power (EBI):',
      logisticsFit: 'Logistics Access:',
      clickPrompt: 'Click anywhere on the map to evaluate another site location.',
      analyzeWithAi: 'Analyze with AI Consultant',
      close: 'Close',
    },
    drawer: {
      population: 'Population',
      density: 'Density',
      densityUnit: 'people/km²',
      ebiScore: 'EBI Score',
      ebiRank: 'EBI 2026 Rank',
      ebiSubIndicesTitle: 'EBI 2026 Sub-Indices',
      ebiSubHumanResourcesInfra: 'Infra & Human Resources',
      ebiSubB2c: 'B2C',
      ebiSubB2b: 'B2B',
      onlineGrowth: 'Online Growth',
      avgIncome: 'Avg. Income',
      orderVolume: 'Order Volume',
      areaKm2: 'Area',
      estimatedWeightedBadge: 'Estimated (63→34)',
      wardNoFabricationTitle: 'Ward-Level Data Transparency',
      wardNoFabricationNotice:
        'Official statistical indicators (GSO 2025 & VECOM EBI 2026) are published at National and 34-Province levels only and are never fabricated at Ward level. Authentic area, boundaries, and local OSM POIs remain available below.',
      inspectParentProvince: 'Inspect Parent Province',
      localPoisTitle: 'Local Logistics & Retail POIs',
      zeroLocalPois: '0 POIs mapped in OSM within this ward',
      parentProvinceLabel: 'Parent Province',
      askAi: 'Ask AI Consultant about this region',
      chartsTitle: 'Demographics & Age Distribution',
      channelsTitle: 'E-Commerce Platform Breakdown',
      close: 'Close details',
      levelCountry: 'Country',
      levelProvince: 'Province / City',
      levelWard: 'Ward / Commune / Special Zone',
    },
    charts: {
      ageGroups: {
        under18: 'Under 18',
        age18_24: '18 - 24',
        age25_34: '25 - 34',
        age35_50: '35 - 50',
        above50: 'Over 50',
      },
      channels: {
        shopee: 'Shopee',
        tiktok: 'TikTok Shop',
        lazada: 'Lazada',
        others: 'Others',
      },
      ageTitle: 'Customer Age Distribution',
      channelTitle: 'E-Commerce Channel Share',
      populationShare: 'Share (%)',
    },
    legend: {
      titleEbi: 'Purchasing Power & EBI Index',
      titleDemographics: 'Population Density (people/km²)',
      low: 'Low',
      medium: 'Medium',
      high: 'High / Very High',
      warehouse: 'Hub / Post Office',
      mall: 'Mall / Supermarket',
    },
    aiDialog: {
      title: 'AI Strategic E-Commerce Consultant',
      subtitle: 'Gemini 4 Hydrogen & Auto-Fallback • Needs – Wants – Demand – Behavior Framework',
      currentRegion: 'Target Region',
      nationalName: 'Vietnam (National)',
      noRegionSelected: 'No specific region selected (using national overview)',
      selectPrompt: 'Tip: Select a Province/City or Ward/Commune on the map for localized strategic depth.',
      systemContextTitle: '4-Layer Spatial Data Context',
      population: 'Population',
      density: 'Density',
      ebiScore: 'EBI Score',
      avgIncome: 'Avg. Monthly Income',
      avgOrderValue: 'Avg. Order Value (AOV)',
      logisticsPois: 'Logistics Hubs',
      retailPois: 'Retail Competitors',
      noData: 'No data',
      provenanceOfficial: 'Official',
      provenanceEstimated: 'Estimated',
      provenanceEstimatedWeighted: 'Estimated (63→34)',
      provenanceMissing: 'Missing',
      tierCountry: 'Country Tier',
      tierProvince: 'Province / City',
      tierWard: 'Ward / Commune / Special Zone',
      ebiRank: 'EBI 2026 Rank',
      ebiSubHumanResourcesInfra: 'Infra & Human Resources',
      ebiSubB2c: 'B2C',
      ebiSubB2b: 'B2B',
      scenarioSectionTitle: 'Select Target Business Scenario',
      scenarios: {
        o2o_showroom: {
          title: 'O2O Showroom / Satellite Hub',
          description: 'Focuses on EBI readiness, AOV, online orders & express fulfillment.',
          badge: 'Default',
        },
        sme_retail: {
          title: 'SME Retail Chain (Cosmetics, Fashion, FMCG)',
          description: 'Focuses on Gen Z / working-age share, income & retail competition.',
          badge: 'Retail',
        },
        last_mile_logistics: {
          title: 'Last-Mile Logistics / Transfer Hub',
          description: 'Contrasts order demand density against existing post-office coverage.',
          badge: 'Logistics',
        },
      },
      siteSectionTitle: '3-Concentric-Ring Site Evaluation (0–3km)',
      siteAttachToggle: 'Attached to AI analysis',
      siteDetachToggle: 'Attach site evaluation',
      siteOutOfRegionNote: 'This evaluated point lies outside the currently selected region and defaults to detached. You can toggle it on manually for reference.',
      siteExclusionBadge: 'Exclusion Threshold (< 5,000 pop / Score = 0)',
      siteScoreLabel: 'Suitability Score',
      sitePopulationLabel: '3km Population',
      siteLogisticsLabel: '3km Logistics',
      siteCompetitorsLabel: '3km Competitors',
      requestAnalysis: 'Generate Strategic Report',
      regenerateAnalysis: 'Regenerate Report',
      analyzing: 'Synthesizing 4-layer market data...',
      reasoningStatus: 'Reasoning through market signals...',
      stopGeneration: 'Stop',
      stoppedNotice: 'Generation stopped. Partial report content has been preserved.',
      copyReport: 'Copy Report',
      copiedReport: 'Copied',
      strategicReport: 'Strategic Advisory Report',
      readyPrompt: 'Review the 4-layer data summary above and click "Generate Strategic Report" to begin.',
      fallbackModelTag: 'Fallback',
      fallbackModelTooltip: 'Automatically switched from {primary} for uninterrupted advisory',
      fallbackBanners: {
        offline: 'Browser is offline — displaying deterministic fallback report from regional data.',
        unconfigured: 'Live AI key is not configured — displaying deterministic fallback report from regional data.',
        timeout: 'AI response timed out — switched to deterministic fallback report for uninterrupted planning.',
        rate_limited: 'Rate limit of 5 requests/minute reached. Retry live AI in {seconds}s. Showing fallback report.',
        service_error: 'AI service temporarily unavailable — displaying deterministic fallback report computed from regional metrics.',
      },
      retryLiveAi: 'Retry live AI',
      fallbackFollowUpDisabled: 'Follow-up Q&A is disabled in fallback mode. Click "Retry live AI" to regenerate with live AI.',
      followUpTitle: 'Contextual Follow-Up Q&A',
      suggestedQuestionsTitle: 'Suggested Questions for This Scenario',
      suggestedQuestions: {
        o2o_showroom: [
          'Which price tier and product categories best fit an O2O showroom here?',
          'How should we structure 2-hour express fulfillment and pickup points given current logistics?',
          'What are the top field-survey checks before signing an O2O showroom lease here?',
        ],
        sme_retail: [
          'What price positioning fits Gen Z and working-age shoppers in this region?',
          'What is the biggest competitive risk of opening an SME retail store here?',
          'Should we prioritize Cosmetics, Fashion, or FMCG for healthier unit economics here?',
        ],
        last_mile_logistics: [
          'Is this area underserved or saturated in post offices and transfer hubs relative to order demand?',
          'What hub capacity and optimal service radius (km) would you recommend here?',
          'Which traffic access, truck restriction, and zoning checks are essential on-site?',
        ],
      },
      followUpPlaceholder: 'Ask a follow-up question about this region (max 500 chars)...',
      followUpSend: 'Send',
      followUpRemaining: '{count}/10 follow-up turns left',
      followUpLimitReached: 'Maximum of 10 follow-up turns reached for this session.',
      followUpTooLong: 'Question exceeds 500 characters ({length}/500). Please shorten it.',
      followUpRetry: 'Retry question',
      errorTitle: 'Connection Notice',
      errorMessage: 'Unable to complete the AI request. Prior conversation turns remain preserved.',
      close: 'Close',
      mockControls: {
        badge: 'MOCK AI · AI_MODE=mock',
        title: 'Mock Outcome & Fallback Tester',
        hide: 'Hide',
        shortcutHint: 'Ctrl+Shift+M / ?aiDebug=1',
        appliesToBothHint:
          'Applies to both initial reports and follow-up Q&A (bypasses 5 req/min IP limit).',
        outcomes: {
          success: 'Success (Mock AI)',
          model_failover: 'Model Failover',
          service_error: '503 Service Error',
          rate_limited: '429 Rate Limit',
          unconfigured: 'Unconfigured Key',
          timeout: 'Timeout (~2.5s)',
        },
      },
    },
    map: {
      loading: 'Initializing MapLibre GL Digital Map...',
    },
  },
};
