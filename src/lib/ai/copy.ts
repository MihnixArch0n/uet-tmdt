import type { Language } from '@/lib/i18n/translations';
import type {
  BusinessScenario,
  FallbackReason,
  MockOutcome,
} from '@/types/ai-consultant';

export interface AiDialogCopy {
  title: string;
  subtitle: string;
  close: string;
  tierProvince: string;
  tierWard: string;
  systemContextTitle: string;
  noData: string;
  provinceDefaultNote: string;
  population: string;
  densityUnit: string;
  avgIncome: string;
  roads: string;
  pois: string;
  companies: string;
  logisticsAndRetail: string;
  mockDataNote: string;
  siteSectionTitle: string;
  siteExclusionBadge: string;
  siteAttachToggle: string;
  siteDetachToggle: string;
  siteOutOfRegionNote: string;
  siteScoreLabel: string;
  sitePopulationLabel: string;
  siteCompaniesLabel: string;
  siteRoadLabel: string;
  siteLogisticsLabel: string;
  siteCompetitorsLabel: string;
  siteAddressLabel: string;
  compareSectionTitle: string;
  compareBadge: string;
  compareSiteALabel: string;
  compareSiteBLabel: string;
  scenarioSectionTitle: string;
  scenarios: Record<
    BusinessScenario,
    { title: string; badge: string; description: string }
  >;
  strategicReport: string;
  analyzing: string;
  reasoningStatus: string;
  copyReport: string;
  copiedReport: string;
  readyPrompt: string;
  requestAnalysis: string;
  regenerateAnalysis: string;
  loadingDatasets: string;
  stopGeneration: string;
  stoppedNotice: string;
  interruptedPartialNotice: string;
  interruptedOverloadedNotice: string;
  retryingAfterStreamError: string;
  emptyFollowUpNotice: string;
  retryLiveAi: string;
  fallbackModelTag: string;
  fallbackModelTooltip: string;
  guardrailBadgeLabel: string;
  guardrailBadgeTooltip: string;
  fallbackBanners: Record<FallbackReason, string>;
  followUpTitle: string;
  followUpRemaining: string;
  followUpLimitReached: string;
  suggestedQuestionsTitle: string;
  suggestedQuestions: Record<BusinessScenario, string[]>;
  followUpPlaceholder: string;
  followUpSend: string;
  followUpRetry: string;
  followUpTooLong: string;
  fallbackFollowUpDisabled: string;
  mockControls: {
    badge: string;
    title: string;
    shortcutHint: string;
    hide: string;
    appliesToBothHint: string;
    outcomes: Record<MockOutcome, string>;
  };
}

export const AI_DIALOG_COPY: Record<Language, AiDialogCopy> = {
  vi: {
    title: 'Cố vấn Chiến lược Thị trường AI',
    subtitle: 'Phân tích tổng hợp từ 6 lớp dữ liệu GIS cấp tỉnh & phường/xã',
    close: 'Đóng',
    tierProvince: 'Toàn tỉnh/TP',
    tierWard: 'Phường/Xã/Đặc khu',
    systemContextTitle: 'Ngữ cảnh 6 lớp đã khóa',
    noData: 'Chưa có dữ liệu',
    provinceDefaultNote:
      'Đang tổng hợp toàn tỉnh làm ngữ cảnh mặc định. Nhấp vào một phường/xã, doanh nghiệp, POI hoặc tuyến đường trên bản đồ để thu hẹp phạm vi phân tích.',
    population: 'Dân số & mật độ',
    densityUnit: 'người/km²',
    avgIncome: 'Thu nhập TB/tháng',
    roads: 'Hạ tầng giao thông',
    pois: 'Điểm tiện ích (POI)',
    companies: 'Doanh nghiệp hoạt động',
    logisticsAndRetail: 'Logistics / Bán lẻ',
    mockDataNote:
      'Cả 6 lớp sử dụng dữ liệu thực chính thức (ranh giới NQ 1675/NQ-UBTVQH15, GSO 2025, đường & POI OSM kèm điểm logistics/bán lẻ đã xác minh, doanh nghiệp đăng ký thuế). Các chỉ tiêu chưa công bố được giữ trống, không ước đoán.',
    siteSectionTitle: 'Đánh giá vị trí 3 vòng đồng tâm (0–3 km)',
    siteExclusionBadge: 'Loại trừ (< 5.000 dân)',
    siteAttachToggle: 'Đang đính kèm',
    siteDetachToggle: 'Chưa đính kèm',
    siteOutOfRegionNote:
      'Ghim đánh giá vị trí đang nằm ngoài ranh giới khu vực đã chọn — bật/tắt thủ công nếu vẫn muốn tham chiếu.',
    siteScoreLabel: 'Điểm phù hợp',
    sitePopulationLabel: 'Dân số 3km',
    siteCompaniesLabel: 'Doanh nghiệp',
    siteRoadLabel: 'Đường tiếp cận',
    siteLogisticsLabel: 'Logistics',
    siteCompetitorsLabel: 'Bán lẻ cạnh tranh',
    siteAddressLabel: 'Địa chỉ',
    compareSectionTitle: 'So sánh ứng viên: Vị trí A vs Vị trí B',
    compareBadge: 'Chế độ so sánh',
    compareSiteALabel: 'Vị trí A',
    compareSiteBLabel: 'Vị trí B',
    scenarioSectionTitle: 'Chọn kịch bản kinh doanh mục tiêu',
    scenarios: {
      o2o_showroom: {
        title: 'Showroom O2O',
        badge: 'Đa kênh',
        description: 'Mở showroom trải nghiệm kết hợp kho vệ tinh giao nhanh 2h.',
      },
      sme_retail: {
        title: 'Bán lẻ SME',
        badge: 'Mở rộng',
        description: 'Chuỗi cửa hàng tiện lợi, mỹ phẩm, thời trang hoặc FMCG.',
      },
      last_mile_logistics: {
        title: 'Logistics chặng cuối',
        badge: 'Hạ tầng',
        description: 'Bưu cục, điểm trung chuyển hoặc trạm gom/phát hàng hóa.',
      },
    },
    strategicReport: 'Báo cáo phân tích chiến lược',
    analyzing: 'Đang tổng hợp dữ liệu 6 lớp...',
    reasoningStatus: 'Suy luận phân tích',
    copyReport: 'Sao chép báo cáo',
    copiedReport: 'Đã sao chép',
    readyPrompt:
      'Chọn kịch bản kinh doanh và nhấn "Tạo báo cáo phân tích" để nhận đánh giá chiến lược bám sát 6 lớp dữ liệu.',
    requestAnalysis: 'Tạo báo cáo phân tích',
    regenerateAnalysis: 'Phân tích lại',
    loadingDatasets: 'Đang tải dữ liệu 6 lớp...',
    stopGeneration: 'Dừng tạo',
    stoppedNotice: 'Đã dừng quá trình tạo báo cáo. Bạn có thể bấm "Phân tích lại" bất kỳ lúc nào.',
    interruptedPartialNotice:
      'Kết nối AI bị gián đoạn giữa chừng (nội dung đã nhận vẫn được giữ nguyên). Bạn có thể bấm "Thử lại AI" để tạo lại đầy đủ.',
    interruptedOverloadedNotice:
      'Model AI đang quá tải và bị ngắt giữa chừng (nội dung đã nhận vẫn được giữ nguyên). Bấm "Thử lại AI" để tự chuyển sang model ổn định hơn.',
    retryingAfterStreamError:
      'Model đang quá tải, đang tự động chuyển sang model dự phòng...',
    emptyFollowUpNotice: 'Không nhận được phản hồi từ AI.',
    retryLiveAi: 'Thử lại AI',
    fallbackModelTag: 'Dự phòng',
    fallbackModelTooltip: 'Tự động chuyển từ {primary} do giới hạn tốc độ hoặc lỗi tạm thời.',
    guardrailBadgeLabel: 'Bảo vệ phạm vi',
    guardrailBadgeTooltip:
      'Yêu cầu nằm ngoài phạm vi tư vấn thị trường & GIS của AtlasIQ nên đã được chặn cục bộ.',
    fallbackBanners: {
      auth_required: '',
      offline:
        'Trình duyệt đang ngoại tuyến. Hiển thị báo cáo dự phòng cục bộ từ 6 lớp dữ liệu.',
      unconfigured:
        'Chưa cấu hình khóa API AI (Gemini / OpenRouter) (Live). Hiển thị báo cáo dự phòng cục bộ chính xác theo dữ liệu.',
      timeout:
        'Quá thời gian phản hồi AI. Hiển thị báo cáo dự phòng cục bộ để không gián đoạn phân tích.',
      rate_limited:
        'Vượt giới hạn 5 yêu cầu/phút. Vui lòng thử lại sau {seconds} giây. Báo cáo dự phòng đang được hiển thị.',
      service_error:
        'Dịch vụ AI tạm thời gián đoạn. Hiển thị báo cáo dự phòng cục bộ từ 6 lớp dữ liệu.',
    },
    followUpTitle: 'Hỏi đáp nối tiếp (trong ngữ cảnh đã khóa)',
    followUpRemaining: 'Còn {count} lượt hỏi',
    followUpLimitReached: 'Đã đạt giới hạn 10 lượt hỏi trong phiên này',
    suggestedQuestionsTitle: 'Câu hỏi gợi ý theo kịch bản:',
    suggestedQuestions: {
      o2o_showroom: [
        'Cơ cấu ngành nghề doanh nghiệp tại đây hỗ trợ nhóm sản phẩm O2O nào nhất?',
        'Đánh giá hạ tầng đường trục chính và mật độ logistics để cam kết giao nhanh 2h?',
        'Rủi ro cạnh tranh từ các điểm bán lẻ hiện hữu cần lưu ý khi mở showroom?',
      ],
      sme_retail: [
        'Tệp khách hàng Gen Z và độ tuổi lao động tại khu vực phù hợp định vị giá nào?',
        'Mật độ điểm F&B, giáo dục và bán lẻ cho thấy khoảng trống ngành hàng ở đâu?',
        'Cần khảo sát thực địa những chỉ tiêu nào trước khi ký hợp đồng thuê mặt bằng?',
      ],
      last_mile_logistics: [
        'Đối chiếu số doanh nghiệp sản xuất/cảng biển với độ phủ điểm logistics hiện hữu?',
        'Tỷ lệ đường trục chính, đường phố và ngõ ảnh hưởng gì tới đội xe giao hàng?',
        'Nên ưu tiên quy mô bưu cục hay trạm trung chuyển tại địa bàn này?',
      ],
    },
    followUpPlaceholder: 'Đặt câu hỏi cụ thể về thị trường, hạ tầng hoặc cạnh tranh...',
    followUpSend: 'Gửi',
    followUpRetry: 'Thử lại',
    followUpTooLong: 'Vượt quá giới hạn ({length}/500 ký tự).',
    fallbackFollowUpDisabled:
      'Hỏi đáp nối tiếp tạm khóa khi đang ở chế độ báo cáo dự phòng. Nhấn "Thử lại AI" để khôi phục.',
    mockControls: {
      badge: 'MOCK DEBUG',
      title: 'Điều khiển mô phỏng AI (AI_MODE=mock)',
      shortcutHint: 'Ctrl+Shift+M để ẩn/hiện',
      hide: 'Ẩn',
      appliesToBothHint:
        'Áp dụng cho cả tạo báo cáo và hỏi đáp nối tiếp mà không tiêu tốn token Gemini.',
      outcomes: {
        success: 'Thành công',
        model_failover: 'Failover mô hình',
        service_error: 'Lỗi 503',
        rate_limited: 'Giới hạn 429',
        unconfigured: 'Thiếu API Key',
        timeout: 'Quá thời gian',
      },
    },
  },
  en: {
    title: 'AI Market Research Consultant',
    subtitle: 'Grounded synthesis across all 6 province & ward GIS layers',
    close: 'Close',
    tierProvince: 'Province Overview',
    tierWard: 'Ward / Commune / Special Zone',
    systemContextTitle: 'Locked 6-layer context',
    noData: 'No data',
    provinceDefaultNote:
      'Showing province-wide overview by default. Select a ward, company, POI, or road on the map to narrow the consultation scope.',
    population: 'Population & density',
    densityUnit: 'ppl/km²',
    avgIncome: 'Avg monthly income',
    roads: 'Road network',
    pois: 'POIs (6 categories)',
    companies: 'Active companies',
    logisticsAndRetail: 'Logistics / Retail',
    mockDataNote:
      'All 6 layers use official real data (NQ 1675/NQ-UBTVQH15 boundaries, GSO 2025, OSM roads & POIs with verified logistics/retail records, and official tax-registry companies). Unpublished sub-metrics remain blank rather than fabricated.',
    siteSectionTitle: '3-Concentric-Ring Site Evaluation (0–3 km)',
    siteExclusionBadge: 'Excluded (< 5,000 pop)',
    siteAttachToggle: 'Attached',
    siteDetachToggle: 'Detached',
    siteOutOfRegionNote:
      'Candidate pin lies outside the selected area — toggle manually if you still want it included.',
    siteScoreLabel: 'Suitability',
    sitePopulationLabel: '3km pop',
    siteCompaniesLabel: 'Companies',
    siteRoadLabel: 'Road access',
    siteLogisticsLabel: 'Logistics',
    siteCompetitorsLabel: 'Retail comp.',
    siteAddressLabel: 'Address',
    compareSectionTitle: 'Candidate Comparison: Site A vs Site B',
    compareBadge: 'Compare Mode',
    compareSiteALabel: 'Site A',
    compareSiteBLabel: 'Site B',
    scenarioSectionTitle: 'Select target business scenario',
    scenarios: {
      o2o_showroom: {
        title: 'O2O Showroom',
        badge: 'Omnichannel',
        description: 'Experience showroom paired with a 2-hour satellite fulfillment hub.',
      },
      sme_retail: {
        title: 'SME Retail',
        badge: 'Expansion',
        description: 'Convenience, cosmetics, fashion, or FMCG retail store rollout.',
      },
      last_mile_logistics: {
        title: 'Last-Mile Logistics',
        badge: 'Infra',
        description: 'Post office, transfer station, or local pickup/dispatch hub.',
      },
    },
    strategicReport: 'Strategic analysis report',
    analyzing: 'Synthesizing 6-layer evidence...',
    reasoningStatus: 'Analysis reasoning',
    copyReport: 'Copy report',
    copiedReport: 'Copied',
    readyPrompt:
      'Select a business scenario and click "Generate report" for a consultation grounded in all 6 active GIS layers.',
    requestAnalysis: 'Generate report',
    regenerateAnalysis: 'Regenerate',
    loadingDatasets: 'Loading 6-layer data...',
    stopGeneration: 'Stop',
    stoppedNotice: 'Generation stopped. You can click "Regenerate" at any time.',
    interruptedPartialNotice:
      'AI stream was interrupted mid-response (partial content has been preserved). Click "Retry AI" to regenerate the full analysis.',
    interruptedOverloadedNotice:
      'AI model experienced high demand and disconnected mid-stream (partial content preserved). Click "Retry AI" to switch to a healthier model.',
    retryingAfterStreamError:
      'Model is overloaded, automatically switching to a backup model...',
    emptyFollowUpNotice: 'No response received from AI.',
    retryLiveAi: 'Retry AI',
    fallbackModelTag: 'Fallback',
    fallbackModelTooltip: 'Automatically failed over from {primary} due to rate limit or transient error.',
    guardrailBadgeLabel: 'Scope Guard',
    guardrailBadgeTooltip:
      'Request fell outside AtlasIQ market research & GIS scope and was blocked locally.',
    fallbackBanners: {
      auth_required: '',
      offline:
        'Browser is offline. Showing deterministic local fallback report from all 6 layers.',
      unconfigured:
        'AI API key (Gemini / OpenRouter) is not configured for live mode. Showing deterministic local fallback report.',
      timeout:
        'AI response timed out. Showing deterministic local fallback report so analysis is not blocked.',
      rate_limited:
        'Rate limit (5 req/min) exceeded. Retry in {seconds}s. Showing deterministic fallback report.',
      service_error:
        'AI service is temporarily unavailable. Showing deterministic local fallback report.',
    },
    followUpTitle: 'Follow-up Q&A (locked context)',
    followUpRemaining: '{count} turns left',
    followUpLimitReached: 'Maximum 10 follow-up turns reached in this session',
    suggestedQuestionsTitle: 'Suggested questions:',
    suggestedQuestions: {
      o2o_showroom: [
        'Which local business industries best complement an O2O showroom here?',
        'How well do arterial roads and logistics POIs support 2-hour express delivery?',
        'What competitive risks do existing retail POIs pose for a new showroom?',
      ],
      sme_retail: [
        'How should pricing align with Gen Z and working-age income levels here?',
        'Where do F&B, education, and retail POI distributions reveal whitespace?',
        'Which field-survey checks should precede signing a street-level lease?',
      ],
      last_mile_logistics: [
        'How does local logistics POI coverage compare to manufacturing/port firms?',
        'How does the arterial vs. street vs. alley mix shape delivery fleet choice?',
        'Should we prioritize a neighborhood post office or a sorting/transfer hub?',
      ],
    },
    followUpPlaceholder: 'Ask a follow-up about demand, roads, firms, or competition...',
    followUpSend: 'Send',
    followUpRetry: 'Retry',
    followUpTooLong: 'Exceeds limit ({length}/500 characters).',
    fallbackFollowUpDisabled:
      'Follow-up Q&A is paused in fallback mode. Click "Retry AI" to reconnect.',
    mockControls: {
      badge: 'MOCK DEBUG',
      title: 'AI Simulation Controls (AI_MODE=mock)',
      shortcutHint: 'Ctrl+Shift+M to toggle',
      hide: 'Hide',
      appliesToBothHint:
        'Applies to both reports and follow-up turns without consuming Gemini tokens.',
      outcomes: {
        success: 'Success',
        model_failover: 'Model failover',
        service_error: 'Error 503',
        rate_limited: 'Rate limit 429',
        unconfigured: 'Missing API Key',
        timeout: 'Timeout',
      },
    },
  },
};
