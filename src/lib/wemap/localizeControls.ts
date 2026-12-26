import type { LanguageCode } from '@/store/useMapStore';

interface VehicleCopy {
  selector: string;
  vi: string;
  en: string;
}

const VEHICLE_LABELS: VehicleCopy[] = [
  { selector: '.vehicle-btn-driving', vi: 'Ô tô', en: 'Car' },
  { selector: '.vehicle-btn-motorcycle', vi: 'Xe máy', en: 'Motorcycle' },
  { selector: '.vehicle-btn-cycling', vi: 'Xe đạp', en: 'Bicycle' },
  { selector: '.vehicle-btn-bus', vi: 'Xe bus', en: 'Bus' },
  { selector: '.vehicle-btn-subway', vi: 'Tàu hỏa', en: 'Train' },
  { selector: '.vehicle-btn-walking', vi: 'Đi bộ', en: 'Walking' },
];

function setAttrIfChanged(el: Element, attr: string, value: string): void {
  if (el.getAttribute(attr) !== value) {
    el.setAttribute(attr, value);
  }
}

function setTextIfChanged(el: Element, value: string): void {
  if (el.textContent !== value) {
    el.textContent = value;
  }
}

function translateRouteLabel(text: string, language: LanguageCode): string {
  const trimmed = text.trim();
  if (!trimmed) return text;

  if (language === 'en') {
    if (trimmed === 'Chi tiết tuyến đường') return 'Route details';
    const viaMatch = trimmed.match(/^qua\s+(.+)$/i);
    if (viaMatch) return `via ${viaMatch[1]}`;
    const routeMatch = trimmed.match(/^Tuyến đường\s+(\d+)$/i);
    if (routeMatch) return `Route ${routeMatch[1]}`;
    return text;
  }

  if (trimmed === 'Route details') return 'Chi tiết tuyến đường';
  const viaMatch = trimmed.match(/^via\s+(.+)$/i);
  if (viaMatch) return `qua ${viaMatch[1]}`;
  const routeMatch = trimmed.match(/^Route\s+(\d+)$/i);
  if (routeMatch) return `Tuyến đường ${routeMatch[1]}`;
  return text;
}

function translateDuration(text: string, language: LanguageCode): string {
  const trimmed = text.trim();
  if (!trimmed) return text;

  if (language === 'en') {
    const hm = trimmed.match(/^(\d+)\s*giờ\s*(\d+)\s*p$/i);
    if (hm) return `${hm[1]} hr ${hm[2]} min`;
    const hOnly = trimmed.match(/^(\d+)\s*giờ$/i);
    if (hOnly) return `${hOnly[1]} hr`;
    const mOnly = trimmed.match(/^(\d+)\s*p$/i);
    if (mOnly) return `${mOnly[1]} min`;
    return text;
  }

  const hm = trimmed.match(/^(\d+)\s*hr\s*(\d+)\s*min$/i);
  if (hm) return `${hm[1]} giờ ${hm[2]} p`;
  const hOnly = trimmed.match(/^(\d+)\s*hr$/i);
  if (hOnly) return `${hOnly[1]} giờ`;
  const mOnly = trimmed.match(/^(\d+)\s*min$/i);
  if (mOnly) return `${mOnly[1]} p`;
  return text;
}

function localizeRoutingDom(root: Element, language: LanguageCode): void {
  const isEn = language === 'en';

  const toggleBtn = root.querySelector('.we-routing-toggle-btn');
  if (toggleBtn) {
    const label = isEn ? 'Collapse/Expand' : 'Thu gọn/Mở rộng';
    setAttrIfChanged(toggleBtn, 'title', label);
    setAttrIfChanged(toggleBtn, 'aria-label', label);
  }

  const closeBtn = root.querySelector('.we-routing-close');
  if (closeBtn) {
    const label = isEn ? 'Close routing panel' : 'Đóng bảng chỉ đường';
    setAttrIfChanged(closeBtn, 'aria-label', label);
    setAttrIfChanged(closeBtn, 'title', label);
  }

  const swapBtn = root.querySelector('.swap-btn');
  if (swapBtn) {
    const label = isEn ? 'Reverse route' : 'Đảo chiều đường đi';
    setAttrIfChanged(swapBtn, 'title', label);
    setAttrIfChanged(swapBtn, 'aria-label', label);
  }

  const addBtnLabel = root.querySelector('.we-routing-add-btn span:last-child');
  if (addBtnLabel) {
    setTextIfChanged(addBtnLabel, isEn ? 'Add destination' : 'Thêm điểm đến');
  }

  const backBtn = root.querySelector('.we-routing-instruct-back-btn-fixed');
  if (backBtn) {
    const label = isEn ? 'Back' : 'Quay lại';
    setAttrIfChanged(backBtn, 'title', label);
    setAttrIfChanged(backBtn, 'aria-label', label);
  }

  const deleteBtns = root.querySelectorAll('.we-routing-delete-wp-btn');
  for (const btn of deleteBtns) {
    const label = isEn ? 'Remove stop' : 'Xóa điểm này';
    setAttrIfChanged(btn, 'title', label);
    setAttrIfChanged(btn, 'aria-label', label);
  }

  const inputs = root.querySelectorAll<HTMLInputElement>(
    '.input-fields .input-wrapper input',
  );
  inputs.forEach((input, idx) => {
    let placeholder: string;
    if (idx === 0) {
      placeholder = isEn ? 'Choose starting point' : 'Chọn điểm khởi hành';
    } else if (idx === inputs.length - 1) {
      placeholder = isEn ? 'Choose destination' : 'Chọn điểm đến';
    } else {
      placeholder = isEn ? `Stop ${idx}` : `Điểm dừng ${idx}`;
    }
    setAttrIfChanged(input, 'placeholder', placeholder);
  });

  for (const v of VEHICLE_LABELS) {
    const btn = root.querySelector(v.selector);
    if (btn) {
      const label = isEn ? v.en : v.vi;
      setAttrIfChanged(btn, 'data-tooltip', label);
      setAttrIfChanged(btn, 'aria-label', label);
    }
  }

  const detailBtns = root.querySelectorAll('.we-route-item__btn');
  for (const btn of detailBtns) {
    setTextIfChanged(btn, isEn ? 'Details' : 'Thông tin chi tiết');
  }

  const routeNames = root.querySelectorAll(
    '.we-route-item__name, .we-routing-instruct-header-title-fixed',
  );
  for (const el of routeNames) {
    const next = translateRouteLabel(el.textContent ?? '', language);
    setTextIfChanged(el, next);
  }

  const durations = root.querySelectorAll(
    '.we-route-item__duration, .we-routing-instruct-header-duration',
  );
  for (const el of durations) {
    const next = translateDuration(el.textContent ?? '', language);
    setTextIfChanged(el, next);
  }

  const distances = root.querySelectorAll(
    '.we-route-item__distance, .we-routing-instruct-header-distance',
  );
  for (const el of distances) {
    const raw = el.textContent ?? '';
    const next = isEn
      ? raw.replace(/(\d),(\d+)\s*km/i, '$1.$2 km')
      : raw.replace(/(\d)\.(\d+)\s*km/i, '$1,$2 km');
    setTextIfChanged(el, next);
  }

  const origins = root.querySelectorAll(
    '.we-route-instruct-origin__name, .we-route-instruct-destination__name',
  );
  for (const el of origins) {
    const raw = (el.textContent ?? '').trim();
    if (isEn && raw === 'Ghim đã thả') setTextIfChanged(el, 'Dropped pin');
    else if (!isEn && raw === 'Dropped pin') setTextIfChanged(el, 'Ghim đã thả');
  }
}

function localizeStyleSelectorDom(root: Element, language: LanguageCode): void {
  const isEn = language === 'en';

  const title = root.querySelector('.we-style-selector-title');
  if (title) {
    setTextIfChanged(title, isEn ? 'Map style' : 'Chế độ xem bản đồ');
  }

  const trigger = root.querySelector('.we-style-selector-trigger');
  if (trigger) {
    const label = isEn ? 'Select map style' : 'Chọn chế độ xem bản đồ';
    setAttrIfChanged(trigger, 'title', label);
    setAttrIfChanged(trigger, 'aria-label', label);
  }

  const closeBtn = root.querySelector('.we-style-selector-close');
  if (closeBtn) {
    const label = isEn ? 'Close menu' : 'Đóng menu';
    setAttrIfChanged(closeBtn, 'title', label);
    setAttrIfChanged(closeBtn, 'aria-label', label);
  }
}

/**
 * Translates hardcoded Vietnamese strings emitted by `WeRouting` and
 * `WeStyleSelector` DOM trees cleanly for both `vi` and `en`.
 */
export function localizeWeMapControls(
  container: HTMLElement | null | undefined,
  language: LanguageCode,
): void {
  if (!container) return;

  const routingRoots = container.querySelectorAll(
    '.we-routing-wrapper, .we-routing-container',
  );
  for (const root of routingRoots) {
    localizeRoutingDom(root, language);
  }

  const styleRoots = container.querySelectorAll('.we-style-selector-container');
  for (const root of styleRoots) {
    localizeStyleSelectorDom(root, language);
  }
}

/**
 * Attaches lightweight MutationObservers to `WeRouting` and `WeStyleSelector`
 * containers so dynamically re-rendered inputs, route lists, and instruction
 * headers stay localized automatically. Returns a cleanup function.
 */
export function attachWeMapControlLocalizer(
  container: HTMLElement | null | undefined,
  getLanguage: () => LanguageCode,
): () => void {
  if (!container || typeof MutationObserver === 'undefined') {
    return () => {};
  }

  let isApplying = false;
  const run = () => {
    if (isApplying) return;
    isApplying = true;
    try {
      localizeWeMapControls(container, getLanguage());
    } finally {
      isApplying = false;
    }
  };

  run();

  const observer = new MutationObserver(() => {
    run();
  });

  const observedNodes: Element[] = [];
  const targets = container.querySelectorAll(
    '.we-routing-wrapper, .we-style-selector-container',
  );
  for (const node of targets) {
    observer.observe(node, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    observedNodes.push(node);
  }

  // Fallback if controls were not yet mounted in DOM
  if (observedNodes.length === 0) {
    observer.observe(container, { childList: true, subtree: true });
  }

  return () => {
    observer.disconnect();
  };
}
