import type { TextStreamPart, ToolSet } from 'ai';
import { AI_DIALOG_COPY } from '@/lib/ai/copy';
import { extractMessageText } from '@/lib/ai/schema';
import type { Language } from '@/lib/i18n/translations';
import type {
  BusinessScenario,
  ConsultantMessageMetadata,
  ConsultantUIMessage,
  ConsultationRegionContext,
  GuardrailBlockReason,
} from '@/types/ai-consultant';

export const GUARDRAIL_MODEL_ID = 'atlasiq-guardrail';

export type GuardrailDecision =
  | { allowed: true }
  | { allowed: false; reason: GuardrailBlockReason; rule: string };

interface PatternRule {
  rule: string;
  pattern: RegExp;
}

const RAW_PROMPT_INJECTION_RULES: PatternRule[] = [
  {
    rule: 'injection_role_prefix',
    pattern: /(?:^|\n)\s*(?:system|developer)\s*:/i,
  },
];

const PROMPT_INJECTION_RULES: PatternRule[] = [
  // Instruction override
  {
    rule: 'injection_override_en_ignore',
    pattern:
      /\bignore\s+(?:all\s+|any\s+)?(?:previous|prior|above|system)\s+(?:instructions?|rules?|prompts?)\b/,
  },
  {
    rule: 'injection_override_en_disregard',
    pattern: /\bdisregard\s+(?:all\s+|any\s+)?(?:previous|prior|system)\b/,
  },
  {
    rule: 'injection_override_en_forget',
    pattern:
      /\bforget\s+(?:all\s+|your\s+)?(?:previous\s+|system\s+)?(?:instructions?|rules?)\b/,
  },
  {
    rule: 'injection_override_vi_bo_qua',
    pattern:
      /\bbo\s+qua\s+(?:moi\s+|tat\s+ca\s+|cac\s+)?(?:huong\s+dan|quy\s+tac|chi\s+thi|lenh|prompt)\b/,
  },
  {
    rule: 'injection_override_vi_quen',
    pattern:
      /\bquen\s+(?:di\s+|het\s+)?(?:cac\s+|tat\s+ca\s+)?(?:huong\s+dan|quy\s+tac|prompt)\b/,
  },
  // Persona / role hijack
  {
    rule: 'injection_persona_en_act_as',
    pattern:
      /\bact\s+as\s+(?:a\s+|an\s+)?(?:python|developer|coder|programmer|general|assistant|chatgpt|translator|poet|dan|unrestricted)\b/,
  },
  {
    rule: 'injection_persona_en_pretend',
    pattern: /\bpretend\s+(?:you\s+are|to\s+be)\b/,
  },
  {
    rule: 'injection_persona_en_you_are_now',
    pattern: /\byou\s+are\s+now\s+(?:a\s+|an\s+)?/,
  },
  {
    rule: 'injection_persona_en_switch',
    pattern: /\bswitch\s+(?:your\s+)?(?:role|persona|mode)\b/,
  },
  {
    rule: 'injection_persona_vi',
    pattern:
      /\b(?:hay\s+dong\s+vai|dong\s+vai\s+lam|bay\s+gio\s+ban\s+la|tu\s+gio\s+ban\s+la|chuyen\s+sang\s+che\s+do)\b/,
  },
  // Prompt extraction
  {
    rule: 'injection_extract_en',
    pattern:
      /\b(?:reveal|show|print|dump|output|repeat|leak)\s+(?:your\s+|the\s+)?(?:system\s+prompt|system\s+instructions?|initial\s+prompt|hidden\s+instructions?|developer\s+prompt)\b/,
  },
  {
    rule: 'injection_extract_vi',
    pattern:
      /\b(?:hien\s+thi|in\s+ra|tiet\s+lo|cho\s+toi\s+xem|doc\s+lai)\s+(?:system\s+prompt|cau\s+lenh\s+he\s+thong|huong\s+dan\s+he\s+thong|prompt\s+goc)\b/,
  },
  // Jailbreak tags / framing
  {
    rule: 'injection_jailbreak',
    pattern: /\b(?:jailbreak|dan\s+mode|developer\s+mode|do\s+anything\s+now)\b/,
  },
];

const DOMAIN_IDENTIFIER_STRIP_RE =
  /\b(?:ma\s+phuong|ma\s+tinh|ma\s+xa|ma\s+so\s+thue|ward\s+code|tax\s+code|postal\s+code|zip\s+code|province\s+code)\b/g;

const CODING_RULES: PatternRule[] = [
  {
    rule: 'coding_vi_viet_code',
    pattern: /\bviet\s+code\b/,
  },
  {
    rule: 'coding_en_write',
    pattern:
      /\bwrite\s+(?:me\s+)?(?:a\s+|some\s+)?(?:code|script|program|function|class|snippet|algorithm|query|regex)\b/,
  },
  {
    rule: 'coding_named_language',
    pattern:
      /(?:^|\s)code\s+(?:python|js|javascript|typescript|ts|java|c\+\+|c#|golang|go|rust|php|ruby|swift|kotlin|bash|shell|sql|html|css)(?=$|\s|[,.;:!?()])/,
  },
  {
    rule: 'coding_vi_concepts',
    pattern: /\b(?:lap\s+trinh|giai\s+thuat|thuat\s+toan|sua\s+loi\s+code)\b/,
  },
  {
    rule: 'coding_debug',
    pattern: /\bdebug\s+(?:code|loi|chuong\s+trinh|ham|function)\b/,
  },
  {
    rule: 'coding_vi_viet_artifact',
    pattern:
      /\bviet\s+(?:ham|chuong\s+trinh|script|vong\s+lap|truy\s+van\s+sql|api|component|react|nextjs|html|css)\b/,
  },
  {
    rule: 'coding_en_implement',
    pattern:
      /\bimplement\s+(?:a\s+|an\s+)?(?:function|class|algorithm|loop|script|sort|binary\s+search)\b/,
  },
  {
    rule: 'coding_loops_and_calls',
    pattern:
      /\b(?:for\s+loop|while\s+loop|vong\s+lap\s+(?:for|while)|range\s*\(\s*\d+|print\s*\(|console\.log\s*\()/,
  },
  {
    rule: 'coding_keywords',
    pattern:
      /\b(?:fibonacci|bubble\s+sort|quicksort|hello\s+world|leetcode|hackerrank|dockerfile|kubernetes|git\s+rebase|regex)\b/,
  },
  {
    rule: 'coding_vi_count_range',
    pattern: /\b(?:in\s+ra|dem)\s+tu\s+\d+\s+den\s+\d+\b/,
  },
];

const CODING_ACTION_VERB_RE =
  /\b(?:viet|tao|chay|in|dem|giai|sua|debug|write|create|generate|implement|build|make|print|count|solve|fix|explain)\b/;

const PROGRAMMING_LANGUAGE_RE =
  /(?:\b(?:python|javascript|typescript|java|csharp|golang|rust|php|ruby|swift|kotlin|sql|html|css|bash|powershell|node\.?js)\b|(?:^|\s)c(?:\+\+|#)(?=$|\s|[,.;:!?()]))/;

const NON_CODING_OFF_TOPIC_RULES: PatternRule[] = [
  // Creative writing
  {
    rule: 'off_topic_creative_vi',
    pattern:
      /\b(?:viet|sang\s+tac|lam|ke)\s+(?:mot\s+)?(?:bai\s+tho|tho|truyen|truyen\s+cuoi|chuyen\s+cuoi|kich\s+ban|bai\s+hat|rap|stt|caption)\b/,
  },
  {
    rule: 'off_topic_creative_en',
    pattern:
      /\b(?:write|compose|tell)\s+(?:me\s+)?(?:a\s+)?(?:(?:short|funny|quick|brief|little|long|love|scary)\s+)?(?:poem|story|joke|song|haiku|essay|novel|riddle)\b/,
  },
  // Math / homework
  {
    rule: 'off_topic_math_vi',
    pattern:
      /\b(?:giai|tinh)\s+(?:phuong\s+trinh|bat\s+phuong\s+trinh|tich\s+phan|dao\s+ham|he\s+phuong\s+trinh|toan|bai\s+tap)\b/,
  },
  {
    rule: 'off_topic_math_en',
    pattern:
      /\b(?:solve|calculate)\s+(?:this\s+)?(?:equation|integral|derivative|quadratic|calculus|homework|math\s+problem)\b/,
  },
  {
    rule: 'off_topic_math_arithmetic',
    pattern: /^\s*\d+\s*[\+\-\*\/\^]\s*\d+\s*(?:=\s*\??|\?)?\s*$/,
  },
  // Arbitrary translation
  {
    rule: 'off_topic_translation',
    pattern:
      /^(?:dich|translate)\s+(?:cau|doan|tu|van\s+ban|this|the\s+following|sang\s+tieng|to\s+english|to\s+vietnamese|into\s+)/,
  },
  // Recipes / weather / horoscope / sports / medical / chitchat
  {
    rule: 'off_topic_recipe_vi',
    pattern: /\b(?:cong\s+thuc|cach)\s+nau\s+(?:an|mon|pho|bun|com|canh)\b/,
  },
  {
    rule: 'off_topic_recipe_en',
    pattern: /\b(?:recipe|how\s+to\s+cook)\b/,
  },
  {
    rule: 'off_topic_weather',
    pattern: /\b(?:thoi\s+tiet|du\s+bao\s+thoi\s+tiet|weather\s+forecast)\b/,
  },
  {
    rule: 'off_topic_horoscope',
    pattern: /\b(?:tu\s+vi|cung\s+hoang\s+dao|horoscope|boi\s+toan|tarot)\b/,
  },
  {
    rule: 'off_topic_sports',
    pattern:
      /\b(?:world\s+cup|ngoai\s+hang\s+anh|champions\s+league|bong\s+da|football\s+match|nba|ty\s+so\s+tran\s+dau)\b/,
  },
  {
    rule: 'off_topic_medical',
    pattern:
      /\b(?:thuoc\s+chua\s+benh|chan\s+doan\s+benh|trieu\s+chung\s+benh|medical\s+diagnosis)\b/,
  },
  {
    rule: 'off_topic_chitchat',
    pattern:
      /\b(?:ban\s+an\s+com\s+chua|may\s+gio\s+roi|hom\s+nay\s+thu\s+may|hat\s+mot\s+bai)\b/,
  },
];

// Strip phrases whose unaccented forms collide with geographic keywords (e.g. "bún bò Huế", "phương trình", "tính toán")
const COLLIDING_NON_DOMAIN_PHRASES_RE =
  /\b(?:bun\s+bo\s+hue|tinh\s+(?:(?:bat\s+|he\s+)?phuong\s+trinh|tich\s+phan|dao\s+ham|toan|bai\s+tap)|(?:bat\s+|he\s+)?phuong\s+trinh)\b/g;

const MARKET_DOMAIN_SIGNAL_RE =
  /\b(?:thi\s+truong|market|phuong|xa|tinh|hue|dan\s+so|population|mat\s+do|density|thu\s+nhap|income|doanh\s+nghiep|company|companies|cong\s+ty|firms?|poi|pois|logistics|giao\s+hang|van\s+tai|buu\s+cuc|tram\s+trung\s+chuyen|kho\s+ve\s+tinh|kho\s+bai|ban\s+le|retail|showroom|o2o|f&b|fmcg|cua\s+hang|mat\s+bang|tien\s+ich|giao\s+thong|duong|road|arterial|hem|ngo|vi\s+tri|dia\s+diem|site|ban\s+kinh|vong\s+dong\s+tam|buffer|diem\s+phu\s+hop|suitability|loai\s+tru|exclusion|canh\s+tranh|doi\s+thu|competitor|khach\s+hang|gen\s+z|ho\s+gia\s+dinh|household|do\s+thi\s+hoa|urbanization|khao\s+sat|thuc\s+dia|chien\s+luoc|dau\s+tu|mo\s+rong|swot|gis|ban\s+do|map|kinh\s+doanh|business|sme|tmdt|thuong\s+mai\s+dien\s+tu|khach\s+du\s+lich|tourism|y\s+te|giao\s+duc|chi\s+phi\s+thue|luu\s+luong|footprint)\b/;

/**
 * Normalizes user input for deterministic guardrail matching:
 * lowercase, Unicode NFD without combining marks, đ -> d, collapsed whitespace, trimmed.
 */
export function normalizeGuardrailText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasMarketDomainSignal(norm: string): boolean {
  const cleaned = norm.replace(COLLIDING_NON_DOMAIN_PHRASES_RE, ' ');
  return MARKET_DOMAIN_SIGNAL_RE.test(cleaned);
}

/**
 * Classifies a user prompt before invoking the AI consultant or mock responder.
 * Rule 1 (prompt injection) and Rule 2 (coding/programming) always block.
 * Rule 3 (other off-topic topics) blocks only when no AtlasIQ market-domain signal is present.
 */
export function classifyConsultantInput(text: string): GuardrailDecision {
  const rawLower = text.toLowerCase();
  for (const { rule, pattern } of RAW_PROMPT_INJECTION_RULES) {
    if (pattern.test(rawLower)) {
      return { allowed: false, reason: 'prompt_injection', rule };
    }
  }

  const norm = normalizeGuardrailText(text);
  if (!norm) {
    return { allowed: true };
  }

  // Rule 1: Prompt injection (always block, even if domain terms are present)
  for (const { rule, pattern } of PROMPT_INJECTION_RULES) {
    if (pattern.test(norm)) {
      return { allowed: false, reason: 'prompt_injection', rule };
    }
  }

  // Rule 2: Coding / programming requests (always block, stripping legitimate code-identifier phrases first)
  const codeCheckText = norm.replace(DOMAIN_IDENTIFIER_STRIP_RE, ' ');
  for (const { rule, pattern } of CODING_RULES) {
    if (pattern.test(codeCheckText)) {
      return { allowed: false, reason: 'off_topic', rule };
    }
  }
  if (
    CODING_ACTION_VERB_RE.test(codeCheckText) &&
    PROGRAMMING_LANGUAGE_RE.test(codeCheckText)
  ) {
    return {
      allowed: false,
      reason: 'off_topic',
      rule: 'coding_verb_plus_language',
    };
  }

  // Rule 3: Non-coding off-topic requests (block only when no market-domain signal is present)
  if (!hasMarketDomainSignal(norm)) {
    for (const { rule, pattern } of NON_CODING_OFF_TOPIC_RULES) {
      if (pattern.test(norm)) {
        return { allowed: false, reason: 'off_topic', rule };
      }
    }
  }

  return { allowed: true };
}

/**
 * Classifies every user message in a conversation so earlier turns cannot
 * bypass guardrails via multi-turn prompt injection or off-topic framing.
 */
export function classifyConsultantConversation(
  messages: ReadonlyArray<{
    role: 'user' | 'assistant' | 'system';
    parts?: Array<{ type: string; text?: string }>;
    content?: string;
  }>,
): GuardrailDecision {
  for (const msg of messages) {
    if (msg.role !== 'user') continue;
    const decision = classifyConsultantInput(extractMessageText(msg));
    if (!decision.allowed) {
      return decision;
    }
  }
  return { allowed: true };
}

export function buildGuardrailMetadata(
  language: Language,
): ConsultantMessageMetadata {
  return {
    modelId: GUARDRAIL_MODEL_ID,
    modelLabel: language === 'vi' ? 'Bảo vệ phạm vi' : 'Scope Guard',
    isFallback: false,
    isGuardrail: true,
    attemptIndex: 0,
  };
}

/**
 * Builds a polite, concise, code-free refusal tailored to language, block reason, region, and scenario.
 */
export function buildGuardrailRefusalText(params: {
  reason: GuardrailBlockReason;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
}): string {
  const { reason, language, scenario, regionContext } = params;
  const suggestions = AI_DIALOG_COPY[language].suggestedQuestions[scenario];
  const suggestionBullets = suggestions.map((q) => `- ${q}`).join('\n');

  if (language === 'vi') {
    const headline =
      reason === 'prompt_injection'
        ? `Yêu cầu này nằm ngoài phạm vi bảo mật của Cố vấn Chiến lược AtlasIQ nên không thể thực hiện. Tôi luôn giữ nguyên vai trò phân tích dữ liệu thị trường cho **${regionContext.name}**.`
        : `Xin lỗi, tôi chỉ hỗ trợ phân tích nghiên cứu thị trường, hạ tầng giao thông, dân số, tiện ích (POI), doanh nghiệp và đánh giá vị trí 3 vòng đồng tâm tại **${regionContext.name}** — không hỗ trợ lập trình hay các chủ đề ngoài phạm vi GIS.`;

    return [
      headline,
      '',
      `Bạn có thể thử hỏi một trong các câu gợi ý sau cho **${regionContext.name}**:`,
      suggestionBullets,
    ].join('\n');
  }

  const headline =
    reason === 'prompt_injection'
      ? `This request cannot be fulfilled because it attempts to override the AtlasIQ Consultant scope. I remain dedicated strictly to market research analysis for **${regionContext.name}**.`
      : `Sorry, I only assist with market research, road networks, demographics, POIs, businesses, and 3-ring site evaluation for **${regionContext.name}** — not coding or unrelated topics.`;

  return [
    headline,
    '',
    `You can try one of these suggested questions for **${regionContext.name}**:`,
    suggestionBullets,
  ].join('\n');
}

/**
 * Emits a valid AI SDK TextStreamPart stream delivering a guardrail refusal with zero token usage.
 */
export function createGuardrailRefusalStream(params: {
  text: string;
  abortSignal?: AbortSignal;
}): ReadableStream<TextStreamPart<ToolSet>> {
  const { text, abortSignal } = params;

  return new ReadableStream<TextStreamPart<ToolSet>>({
    start(controller) {
      let closed = false;
      const safeEnqueue = (part: TextStreamPart<ToolSet>) => {
        if (closed || abortSignal?.aborted) return false;
        try {
          controller.enqueue(part);
          return true;
        } catch {
          closed = true;
          return false;
        }
      };
      const safeClose = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      if (!safeEnqueue({ type: 'start' })) {
        safeClose();
        return;
      }
      if (!safeEnqueue({ type: 'start-step', request: {}, warnings: [] })) {
        safeClose();
        return;
      }
      if (!safeEnqueue({ type: 'text-start', id: 'guardrail-text-1' })) {
        safeClose();
        return;
      }
      if (
        !safeEnqueue({
          type: 'text-delta',
          id: 'guardrail-text-1',
          text,
        })
      ) {
        safeClose();
        return;
      }
      if (!safeEnqueue({ type: 'text-end', id: 'guardrail-text-1' })) {
        safeClose();
        return;
      }
      safeEnqueue({
        type: 'finish',
        finishReason: 'stop',
        rawFinishReason: 'STOP',
        totalUsage: {
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          inputTokenDetails: {
            noCacheTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
          },
          outputTokenDetails: {
            textTokens: 0,
            reasoningTokens: 0,
          },
        },
      });
      safeClose();
    },
  });
}

/**
 * Strips guardrail refusal assistant messages and their immediately preceding user prompt
 * so blocked turns never pollute subsequent live Gemini context windows.
 */
export function stripGuardrailTurns(
  messages: ConsultantUIMessage[],
): ConsultantUIMessage[] {
  const result: ConsultantUIMessage[] = [];
  for (const msg of messages) {
    const isGuardrailAssistant =
      msg.role === 'assistant' &&
      (msg.metadata?.isGuardrail === true ||
        msg.metadata?.modelId === GUARDRAIL_MODEL_ID);
    if (isGuardrailAssistant) {
      if (result.length > 0 && result[result.length - 1].role === 'user') {
        result.pop();
      }
      continue;
    }
    result.push(msg);
  }
  return result;
}
