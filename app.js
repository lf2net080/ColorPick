"use strict";

const content = document.querySelector("#content");
const navigation = document.querySelector("#navigation");
const overlay = document.querySelector("#overlay");
const statusMessage = document.querySelector("#status");
const seasonNames = ["봄 웜", "여름 쿨", "가을 웜", "겨울 쿨"];
const toneNames = ["라이트", "뮤트", "브라이트"];
const defaultProfile = { season: "여름 쿨", tone: "라이트" };
const storageKey = "colorpick-app-v1";
const favoriteRows = [...document.querySelector("#favorites").content.querySelectorAll('[data-name^="찜 상품 /"]')];
const catalog = favoriteRows.map(row => {
  const [name, description, price] = [...row.querySelector('[data-name="제품 정보"]').querySelectorAll("p")]
    .map(text => text.textContent.trim());
  return {
    name, description, price, image: row.querySelector("img").getAttribute("src"),
    category: row.dataset.name.split(" / ")[1].split(" · ")[0],
  };
});
const initialState = { profiles: [], activeProfile: 0, favorites: catalog.map(item => item.name), cart: {} };
let state = initialState;
try {
  state = { ...initialState, ...JSON.parse(localStorage.getItem(storageKey)) };
} catch {
  // Browsers can block local storage for local files. The app can still run in memory.
}

let registered = state.profiles.length > 0;
let profileMode = "primary";
let profileReturn = "";
let draft = { ...(state.profiles[state.activeProfile] || defaultProfile) };
const preferences = { category: "전체", mood: "차분하고 부드러운", colors: new Set([0, 1]) };
let favoriteFilter = "전체";
let shopFilter = "전체";
let currentScreen;
let overlayTimer;
let toastTimer;
let opener;
let signedOut = false;

const routeForTab = {
  홈: () => registered ? "home-personal" : "home",
  쇼핑: () => registered ? "shop-personal" : "shop",
  맞춤추천: () => "recommend",
  찜: () => "favorites",
  마이: () => signedOut ? "login" : "my",
};
const activeTabs = {
  home: "홈", "home-personal": "홈", shop: "쇼핑", "shop-personal": "쇼핑",
  recommend: "맞춤추천", "register-color": "맞춤추천", "recommendation-options": "맞춤추천",
  "color-guide": "맞춤추천", favorites: "찜", my: "마이", "color-profile": "마이",
};
const prototypeVariable = "VariableID:687:155";

function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* In-memory state remains usable. */ }
}

function findNode(id, root = content) {
  return root.querySelector(`[data-node-id="${id}"]`);
}

function announce(message) {
  clearTimeout(toastTimer);
  statusMessage.textContent = message;
  toastTimer = setTimeout(() => { statusMessage.textContent = ""; }, 2700);
}

function activate(element, handler, label) {
  if (!element) return;
  element.dataset.action = "true";
  if (!element.matches("button, a[href], input")) {
    element.setAttribute("role", "button");
    element.tabIndex = 0;
  }
  if (label) element.setAttribute("aria-label", label);
  element.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    handler(event);
  });
}

function setupUnlinkedControls() {
  const candidates = content.querySelectorAll([
    "button", 'a[href="#"]', '[role="button"]',
    '[data-name^="메뉴 /"]', '[data-name^="바로가기 /"]',
    '[data-name="02_회원 프로필"]', '[data-name="아이콘 / settings"]',
    '[data-name="전체보기 버튼"]', '[data-name^="광고 배너 "]:not(:empty)',
    '[data-name^="제품 카드 "]', '[data-name^="추천 제품 "]',
    '[data-node-id="563:178"]', '[data-node-id="563:180"]',
    '[data-node-id="563:246"]', '[data-node-id="563:250"]', '[data-node-id="563:254"]',
  ].join(","));

  let activeControl;
  for (const control of candidates) {
    if (control.matches('[data-action], :disabled, a[href]:not([href="#"])')) continue;
    if (prototypeInteractions[control.dataset.nodeId]?.some(item => item.trigger.type === "ON_CLICK")) continue;

    const name = control.dataset.name;
    const label = name === "아이콘 / settings" ? "설정" :
      name === "02_회원 프로필" ? "회원 프로필" :
      name?.includes(" / ") ? name.split(" / ").at(-1) : undefined;

    control.dataset.unlinkedControl = "";
    control.setAttribute("aria-pressed", "false");
    activate(control, () => {
      activeControl?.setAttribute("aria-pressed", "false");
      activeControl = control;
      control.setAttribute("aria-pressed", "true");
    }, label);
  }
}

function go(name) {
  if (name === currentScreen) return;
  history.pushState(null, "", `#${name}`);
  render(name);
}

function readRoute() {
  const requested = location.hash.slice(1);
  const template = document.getElementById(requested);
  if (!template?.matches("template") || requested.startsWith("summer-") || requested.startsWith("preview-")) {
    return routeForTab.홈();
  }
  if (!registered && requested === "home-personal") return "home";
  if (!registered && requested === "shop-personal") return "shop";
  return requested;
}

function render(name) {
  const template = document.getElementById(name);
  if (!(template instanceof HTMLTemplateElement)) return;
  closeOverlay(false);
  currentScreen = name;
  content.replaceChildren(template.content.cloneNode(true));
  navigation.replaceChildren();
  const nav = content.querySelector("[data-bottom-nav]");
  if (nav) {
    nav.classList.add("app-nav");
    navigation.append(nav);
  }
  const designHeight = `${template.dataset.height}px`;
  content.style.setProperty("--screen-height", nav ? `calc(${designHeight} - var(--navigation-height))` : designHeight);
  content.scrollTop = 0;
  if (nav) {
    nav.querySelectorAll('[data-name^="GNB /"]').forEach(item => {
      const tab = item.dataset.name.split(" / ")[1];
      if (tab === activeTabs[name]) item.setAttribute("aria-current", "page");
      activate(item, () => go(routeForTab[tab]()), tab);
    });
  }
  syncProfileText();
  setupColorChoices(name);
  if (name === "favorites") setupFavorites();
  if (name === "shop" || name === "shop-personal" || name.startsWith("home")) setupProducts(name);
  if (name === "login" || name === "signup") setupAuth(name);
  setupHeader();
  setupUnlinkedControls();
}

function saveProfile() {
  const slot = profileMode === "add" ? state.profiles.length : state.activeProfile;
  state.profiles[slot] = { ...draft, mood: preferences.mood };
  state.activeProfile = slot;
  registered = true;
  profileMode = "primary";
  persist();
}

function setProfileMode(mode) {
  if (mode === "add" && state.profiles.length >= 3) {
    announce("컬러 프로필은 최대 3개까지 등록할 수 있어요.");
    return false;
  }
  profileMode = mode;
  profileReturn = currentScreen;
  draft = { ...(mode === "add" ? defaultProfile : state.profiles[state.activeProfile] || draft) };
  return true;
}

function runActions(actions, source) {
  for (const action of actions) {
    const destination = screenNames[action.destinationId];
    switch (action.type) {
      case "NAVIGATE_TO":
        if (destination) go(destination);
        break;
      case "CONDITIONAL": {
        const block = action.conditionalBlocks.find(item =>
          !item.condition || (item.condition.value?.id === prototypeVariable && registered));
        if (block) runActions(block.actions, source);
        break;
      }
      case "SET_VARIABLE":
        if (source.dataset.nodeId === "532:207") saveProfile();
        if (source.dataset.nodeId === "559:241") signedOut = true;
        if (source.dataset.nodeId === "563:352") signedOut = false;
        if (action.variableId === prototypeVariable) registered = action.variableValue.value;
        break;
      case "OPEN_OVERLAY":
        opener = source;
        showOverlay(destination, action.transition);
        break;
      case "SWAP_OVERLAY":
        showOverlay(destination, action.transition);
        break;
      case "CLOSE_OVERLAY":
        closeOverlay();
        break;
    }
  }
}

function showOverlay(name, transition) {
  const template = document.getElementById(name);
  if (!template) return;
  clearTimeout(overlayTimer);
  overlay.replaceChildren(template.content.cloneNode(true));
  overlay.hidden = false;
  content.inert = navigation.inert = true;
  const sheet = overlay.querySelector('[data-name="여름 쿨 시트"]');
  if (sheet && name !== "summer-enter") {
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-label", "여름 쿨 자세히 보기");
    sheet.tabIndex = -1;
    sheet.focus({ preventScroll: true });
    if (transition?.duration) {
      sheet.style.setProperty("--transition-duration", `${transition.duration * 1000}ms`);
      sheet.classList.add(transition.type === "SMART_ANIMATE" ? "overlay-slide" : "overlay-fade");
    }
  }
  const root = overlay.firstElementChild;
  const timer = prototypeInteractions[root.dataset.nodeId]?.find(interaction => interaction.trigger.type === "AFTER_DELAY");
  if (timer) overlayTimer = setTimeout(() => runActions(timer.actions, root), timer.trigger.delay * 1000);
}

function closeOverlay(restoreFocus = true) {
  clearTimeout(overlayTimer);
  overlay.hidden = true;
  overlay.replaceChildren();
  content.inert = navigation.inert = false;
  if (restoreFocus) opener?.focus({ preventScroll: true });
  opener = null;
}

function syncProfileText() {
  const chosen = currentScreen === "recommendation-options" ? draft : state.profiles[state.activeProfile] || draft;
  const label = [chosen.season, chosen.tone].filter(Boolean).join(" ");
  content.querySelectorAll("p").forEach(text => {
    if (text.children.length) return;
    const value = text.textContent.trim();
    if (value === "여름 쿨 · 라이트") text.textContent = [chosen.season, chosen.tone].filter(Boolean).join(" · ");
    if (["여름 쿨 라이트", "여름 쿨 뮤트"].includes(value)) text.textContent = label;
    if (value === "여름 쿨 뮤트에 어울리는") text.textContent = `${label}에 어울리는`;
    if (currentScreen === "color-profile" && value === "1/3") text.textContent = `${state.profiles.length}/3`;
  });
  if (currentScreen !== "color-profile") return;
  const representative = findNode("569:164");
  if (state.profiles.length === 0) {
    representative.querySelector("p").textContent = "등록된 컬러 프로필이 없어요.";
    findNode("569:186").hidden = true;
    findNode("569:173").hidden = true;
    return;
  }
  if (state.profiles.length > 1) {
    activate(representative, () => {
      state.activeProfile = (state.activeProfile + 1) % state.profiles.length;
      draft = { ...state.profiles[state.activeProfile] };
      persist();
      render("color-profile");
    }, "다음 컬러 프로필 보기");
  }
}

function setSelected(element, selected) {
  element.dataset.selected = selected;
  element.setAttribute("aria-pressed", selected);
}

function setupColorChoices(name) {
  if (name === "register-color") {
    const seasons = [...content.querySelectorAll('[data-name^="유형 /"]')];
    const tones = [...findNode("527:164").querySelectorAll('[data-name^="선택 /"]')];
    const refresh = () => {
      seasons.forEach((item, index) => setSelected(item, draft.season === seasonNames[index]));
      tones.forEach((item, index) => setSelected(item, draft.tone === toneNames[index]));
    };
    seasons.forEach((item, index) => {
      const dot = item.querySelector('[data-name="선택 상태"]');
      dot.replaceChildren();
      dot.classList.add("selection-dot");
      activate(item, () => { draft.season = seasonNames[index]; refresh(); }, seasonNames[index]);
    });
    tones.forEach((item, index) =>
      activate(item, () => {
        draft.tone = draft.tone === toneNames[index] ? "" : toneNames[index];
        refresh();
      }, toneNames[index]));
    refresh();
  }
  if (name === "recommendation-options") {
    const category = [...findNode("532:164").querySelectorAll('[data-name^="선택 /"]')];
    const mood = [...content.querySelectorAll('[data-name^="분위기 /"]')];
    const colors = [...content.querySelectorAll('[data-name^="선호 컬러"]')].filter(item => /\d/.test(item.dataset.name));
    const update = () => {
      category.forEach(item => {
        item.dataset.filter = "";
        item.setAttribute("aria-pressed", item.dataset.name.endsWith(`/ ${preferences.category}`));
      });
      mood.forEach(item => setSelected(item, item.dataset.name.endsWith(`/ ${preferences.mood}`)));
      colors.forEach((item, i) => setSelected(item, preferences.colors.has(i)));
      const counter = [...findNode("532:188").querySelectorAll("p")].find(text => /\d\/3 선택/.test(text.textContent));
      if (counter) counter.textContent = `${preferences.colors.size}/3 선택`;
    };
    category.forEach(item => {
      const label = item.dataset.name.split(" / ")[1];
      activate(item, () => { preferences.category = label; update(); }, label);
    });
    mood.forEach(item => {
      const label = item.dataset.name.split(" / ")[1];
      const dot = item.querySelector('[data-name="선택 상태"]');
      dot.replaceChildren();
      dot.classList.add("selection-dot");
      activate(item, () => { preferences.mood = label; update(); }, label);
    });
    const checkLayer = colors[0].querySelector('[data-name="아이콘 / check"]');
    colors.forEach((item, index) => {
      const swatch = item.querySelector('[data-name="컬러"]');
      if (!swatch.firstElementChild) {
        const icon = checkLayer.cloneNode(true);
        icon.removeAttribute("data-node-id");
        swatch.append(icon);
      }
      activate(item, () => {
        if (preferences.colors.has(index)) preferences.colors.delete(index);
        else if (preferences.colors.size < 3) preferences.colors.add(index);
        else announce("선호 컬러는 최대 3개까지 선택할 수 있어요.");
        update();
      }, `선호 컬러 ${index + 1}`);
    });
    update();
  }
  if (name === "color-guide") {
    content.querySelectorAll('[data-name^="유형 안내 /"]').forEach(item => {
      const season = item.dataset.name.split(" / ")[1];
      if (season !== "여름 쿨") activate(item, () => {
        const info = [...item.querySelectorAll("p")].map(p => p.textContent.trim());
        openPanel(season, panel => panel.append(make("p", info[1])));
      }, season);
    });
  }
}

function findProduct(text) {
  return catalog.find(item => text.includes(item.name));
}

function setupFavorites() {
  const tabs = [...content.querySelectorAll('[data-name^="카테고리 /"]')];
  const rows = [...content.querySelectorAll('[data-name^="찜 상품 /"]')];
  const list = findNode("554:194");
  const empty = make("p", "이 카테고리에 찜한 상품이 없어요.", "empty-list");
  list.parentElement.append(empty);
  function refresh() {
    let visible = 0;
    tabs.forEach(tab => {
      tab.dataset.filter = "";
      tab.setAttribute("aria-pressed", tab.dataset.name.endsWith(`/ ${favoriteFilter}`));
    });
    rows.forEach(row => {
      const product = findProduct(row.textContent);
      const saved = product && state.favorites.includes(product.name);
      row.hidden = !saved || (favoriteFilter !== "전체" && favoriteFilter !== product.category);
      if (!row.hidden) visible++;
    });
    findNode("554:187").querySelectorAll("p").forEach(text => {
      if (/^\(\d+개\)$/.test(text.textContent.trim())) text.textContent = `(${state.favorites.length}개)`;
    });
    empty.hidden = visible > 0;
  }
  tabs.forEach(tab => {
    const label = tab.dataset.name.split(" / ")[1];
    activate(tab, () => { favoriteFilter = label; refresh(); }, label);
  });
  rows.forEach(row => {
    const product = findProduct(row.textContent);
    if (!product) return;
    activate(row.querySelector('[data-name="찜 해제 버튼"]'), () => {
      toggleFavorite(product);
      refresh();
    }, `${product.name} 찜 해제`);
    activate(row.querySelector('[data-name="장바구니 버튼"]'), () => addToCart(product), `${product.name} 장바구니에 담기`);
    activate(row.querySelector('[data-name="제품 이미지"]'), () => showProduct(product, refresh), product.name);
  });
  refresh();
}

function categoryFor(name) {
  if (/틴트|립/.test(name)) return "립";
  if (/섀도우/.test(name)) return "아이섀도우";
  if (/블러셔/.test(name)) return "블러셔";
  return "하이라이터";
}

function setupProducts(name) {
  content.querySelectorAll('[data-name^="제품 카드"], [data-name^="추천 제품 "]').forEach(card => {
    const product = findProduct(card.textContent);
    if (product) activate(card, () => showProduct(product), product.name);
  });
  if (name === "shop-personal" && preferences.category !== "전체") {
    const cards = [...findNode("510:177").children];
    const category = { 립: "립", 아이: "아이섀도우", 치크: "블러셔" }[preferences.category];
    const matching = cards.filter(card => categoryFor(card.textContent) === category);
    const ordered = [...matching, ...cards.filter(card => !matching.includes(card))];
    ordered.forEach((card, index) => { card.style.top = `${index * 68}px`; });
    findNode("510:177").append(...ordered);
  }
  if (name !== "shop") return;
  const filters = [...findNode("458:123").querySelectorAll('[data-name^="카테고리 /"]')];
  const list = findNode("458:132");
  const cards = [...list.children].filter(card => card.dataset.name?.startsWith("제품 카드"));
  const moreResults = make("div", "", "filtered-results");
  list.append(moreResults);
  const refresh = () => {
    filters.forEach(filter => {
      filter.dataset.filter = "";
      filter.setAttribute("aria-pressed", filter.dataset.name.endsWith(`/ ${shopFilter}`));
    });
    let visible = 0;
    cards.forEach(card => {
      card.hidden = shopFilter !== "전체" && categoryFor(card.textContent) !== shopFilter;
      if (!card.hidden) card.style.left = `${visible++ * (362 / 3)}px`;
    });
    moreResults.replaceChildren();
    if (!visible) {
      catalog.filter(product => product.category === shopFilter).forEach(product => {
        const card = make("button", "", "filtered-product");
        const image = make("img");
        image.src = product.image;
        image.alt = "";
        card.append(image, make("span", product.name), make("span", product.price));
        activate(card, () => showProduct(product), product.name);
        moreResults.append(card);
      });
    }
    list.scrollLeft = 0;
  };
  filters.forEach(filter => {
    const label = filter.dataset.name.split(" / ")[1];
    activate(filter, () => { shopFilter = label; refresh(); }, label);
  });
  refresh();
}

function setupHeader() {
  content.querySelectorAll('[data-name="아이콘 / search"]').forEach(item => activate(item, showSearch, "검색"));
  content.querySelectorAll('[data-name="아이콘 / bell"]').forEach(item => activate(item,
    () => openPanel("알림", panel => panel.append(make("p", "새 알림이 없어요."))), "알림"));
  content.querySelectorAll('[data-name="아이콘 / bag"]').forEach(item => activate(item, showCart, "장바구니"));
}

function make(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function openPanel(title, build) {
  if (overlay.hidden) opener = document.activeElement;
  const cover = make("button", "", "auxiliary-backdrop");
  cover.setAttribute("aria-label", "닫기");
  cover.addEventListener("click", () => closeOverlay());
  const sheet = make("section", "", "auxiliary-sheet");
  sheet.tabIndex = -1;
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", title);
  sheet.append(make("h2", title));
  build(sheet);
  overlay.replaceChildren(cover, sheet);
  overlay.hidden = false;
  content.inert = navigation.inert = true;
  (sheet.querySelector("input") || sheet).focus();
}

function addToCart(product) {
  state.cart[product.name] = (state.cart[product.name] || 0) + 1;
  persist();
  announce("장바구니에 담았어요.");
}

function toggleFavorite(product) {
  const alreadySaved = state.favorites.includes(product.name);
  state.favorites = alreadySaved ? state.favorites.filter(name => name !== product.name) : [...state.favorites, product.name];
  persist();
  announce(alreadySaved ? "찜 목록에서 삭제했어요." : "찜 목록에 추가했어요.");
}

function showProduct(product, refreshFavorites) {
  openPanel(product.name, panel => {
    panel.classList.add("product-sheet");
    const image = make("img", "", "product-image");
    image.src = product.image;
    image.alt = product.name;
    const actions = make("div", "", "product-actions");
    const favorite = make("button", "", "product-heart");
    const heart = make("img");
    heart.alt = "";
    favorite.setAttribute("aria-label", "찜하기");
    favorite.append(heart);

    function updateHeart() {
      const saved = state.favorites.includes(product.name);
      favorite.setAttribute("aria-pressed", saved);
      heart.src = saved ? "assets/657377a63714e9b4.svg" : "assets/fd49bc280fc0308b.svg";
    }

    const buy = make("button", "바로구매", "buy-button");
    const cart = make("button", "장바구니");
    updateHeart();
    favorite.addEventListener("click", () => {
      toggleFavorite(product);
      updateHeart();
      refreshFavorites?.();
    });
    buy.addEventListener("click", () => confirmPurchase(product, refreshFavorites));
    cart.addEventListener("click", () => addToCart(product));
    actions.append(favorite, buy, cart);
    panel.append(image, make("p", product.description), make("p", product.price, "product-price"), actions);
  });
}

function confirmPurchase(product, refreshFavorites) {
  openPanel("바로구매", panel => {
    panel.classList.add("product-sheet");
    const actions = make("div", "", "purchase-actions");
    const back = make("button", "상품 상세로");
    const confirm = make("button", "데모 구매 확인", "buy-button");
    back.addEventListener("click", () => showProduct(product, refreshFavorites));
    confirm.addEventListener("click", () => {
      closeOverlay();
      announce("데모 구매를 확인했어요.");
    });
    actions.append(back, confirm);
    panel.append(make("p", product.name), make("p", `1개 · ${product.price}`, "product-price"), actions);
  });
}

function showCart() {
  openPanel("장바구니", panel => {
    const items = catalog.filter(item => state.cart[item.name] > 0);
    if (!items.length) {
      panel.append(make("p", "장바구니가 비어 있어요."));
      return;
    }
    const list = make("ul");
    items.forEach(product => {
      const row = make("li", `${product.name} · ${state.cart[product.name]}개`);
      const remove = make("button", "삭제");
      remove.setAttribute("aria-label", `${product.name} 삭제`);
      remove.addEventListener("click", () => {
        delete state.cart[product.name];
        persist();
        showCart();
      });
      row.append(remove);
      list.append(row);
    });
    panel.append(list);
  });
}

function showSearch() {
  openPanel("상품 검색", panel => {
    const input = make("input");
    input.type = "search";
    input.placeholder = "상품명을 입력해 주세요";
    input.setAttribute("aria-label", "상품명");
    const results = make("ul");
    const refresh = () => {
      const query = input.value.trim().toLowerCase();
      results.replaceChildren();
      const matches = catalog.filter(item => `${item.name} ${item.category}`.toLowerCase().includes(query));
      matches.forEach(product => {
        const row = make("li", product.name);
        const button = make("button", "보기");
        button.addEventListener("click", () => showProduct(product));
        row.append(button);
        results.append(row);
      });
      if (!matches.length) results.append(make("li", "검색 결과가 없어요."));
    };
    input.addEventListener("input", refresh);
    panel.append(input, results);
    refresh();
  });
}

function setupAuth(name) {
  const screen = content.firstElementChild;
  const form = make("form");
  for (const attribute of screen.attributes) form.setAttribute(attribute.name, attribute.value);
  form.append(...screen.childNodes);
  screen.replaceWith(form);
  form.addEventListener("keydown", event => {
    if (event.key !== "Enter" || !event.target.matches("input")) return;
    event.preventDefault();
    form.requestSubmit();
  });
  const fieldTypes = { 이메일: "email", 비밀번호: "password", "휴대폰 번호": "tel", 인증번호: "text" };
  const fields = {};
  content.querySelectorAll('[data-name="입력창"]').forEach(field => {
    const placeholder = field.querySelector("p");
    const label = field.parentElement.querySelector("p");
    const key = label.textContent.trim();
    const input = make("input", "", "form-input");
    input.id = `field-${Object.keys(fields).length}`;
    input.type = fieldTypes[key];
    input.placeholder = placeholder.textContent.trim();
    input.setAttribute("aria-label", key);
    input.required = true;
    if (key === "이메일") input.autocomplete = "email";
    if (key === "인증번호") {
      input.inputMode = "numeric";
      input.maxLength = 4;
      input.autocomplete = "one-time-code";
    }
    if (key === "비밀번호") {
      input.autocomplete = name === "login" ? "current-password" : "new-password";
      input.classList.add("has-toggle");
      field.querySelectorAll('[data-name*="eye"]').forEach(icon => activate(icon, () => {
        input.type = input.type === "password" ? "text" : "password";
        icon.setAttribute("aria-label", input.type === "password" ? "비밀번호 보기" : "비밀번호 숨기기");
      }, "비밀번호 보기"));
    }
    const inputLabel = make("label", key, label.className);
    inputLabel.htmlFor = input.id;
    label.replaceWith(inputLabel);
    placeholder.replaceWith(input);
    fields[key] = input;
  });

  function checkable(element, label, checked = false) {
    element.replaceChildren();
    element.classList.add("selection-dot");
    activate(element, () => {
      element.setAttribute("aria-checked", element.getAttribute("aria-checked") !== "true");
    }, label);
    element.setAttribute("role", "checkbox");
    element.setAttribute("aria-checked", checked);
    return element;
  }

  if (name === "login") {
    checkable(findNode("563:176"), "로그인 유지");
    const login = findNode("563:181");
    const attempt = () => {
      if (!fields.이메일.reportValidity() || !fields.비밀번호.reportValidity()) return;
      signedOut = false;
      registered = state.profiles.length > 0;
      go("my");
    };
    activate(login, attempt, "로그인");
    form.addEventListener("submit", event => { event.preventDefault(); attempt(); });
    for (const input of Object.values(fields)) {
      input.addEventListener("input", () => login.classList.toggle("login-ready", !!fields.이메일.value && !!fields.비밀번호.value));
    }
    ["563:187", "563:192", "563:196"].forEach(id => activate(findNode(id), () => {
      signedOut = false;
      registered = state.profiles.length > 0;
      go("my");
    }));
    return;
  }

  const all = checkable(findNode("563:238"), "약관에 모두 동의");
  const terms = ["564:80", "563:244", "563:248", "563:252"].map((id, i) => {
    const element = findNode(id);
    const label = element.parentElement.querySelector("p").textContent.trim();
    return checkable(element, label, i === 0);
  });
  const channels = [checkable(findNode("563:256"), "SMS"), checkable(findNode("563:258"), "이메일")];
  all.addEventListener("click", () => terms.forEach(term => term.setAttribute("aria-checked", all.getAttribute("aria-checked"))));
  terms.forEach(term => term.addEventListener("click", () => {
    all.setAttribute("aria-checked", terms.every(item => item.getAttribute("aria-checked") === "true"));
  }));
  channels.forEach(channel => channel.addEventListener("click", () => {
    if (channel.getAttribute("aria-checked") === "true") terms[3].setAttribute("aria-checked", "true");
  }));
  let codeSent = false;
  activate(findNode("563:229"), () => {
    if (fields["휴대폰 번호"].value.replace(/\D/g, "").length < 10) {
      announce("휴대폰 번호를 확인해 주세요.");
      fields["휴대폰 번호"].focus();
      return;
    }
    codeSent = true;
    announce("미리보기 인증번호는 1234예요.");
    fields.인증번호.focus();
  }, "인증번호 받기");
  function completeSignup() {
    if (!fields.이메일.reportValidity() || !fields.비밀번호.reportValidity()) return;
    if (!/^(?=.*[A-Za-z])(?=.*\d)(?=.*[^\w\s]).{8,}$/.test(fields.비밀번호.value)) {
      announce("비밀번호에 영문, 숫자, 특수문자를 포함해 주세요.");
      fields.비밀번호.focus();
      return;
    }
    if (!codeSent || fields.인증번호.value !== "1234") {
      announce("휴대폰 인증번호를 확인해 주세요.");
      return;
    }
    if (terms.slice(0, 3).some(term => term.getAttribute("aria-checked") !== "true")) {
      announce("필수 약관에 동의해 주세요.");
      return;
    }
    go("signup-complete");
  }
  activate(findNode("564:84"), completeSignup, "가입 완료");
  form.addEventListener("submit", event => { event.preventDefault(); completeSignup(); });
}

document.addEventListener("click", event => {
  if (event.defaultPrevented) return;
  const source = event.target.closest("[data-node-id]");
  if (!source) return;
  const target = [...ancestorNodes(source)].find(node =>
    prototypeInteractions[node.dataset.nodeId]?.some(interaction => interaction.trigger.type === "ON_CLICK"));
  if (!target) return;
  event.preventDefault();
  const id = target.dataset.nodeId;
  if (id === "569:169" && !setProfileMode("add")) return;
  if (id === "569:186") setProfileMode("edit");
  if (id === "461:119") setProfileMode("primary");
  if (id === "522:190") setProfileMode("primary");
  if (id === "527:154" && ["color-profile", "recommend"].includes(profileReturn)) {
    go(profileReturn);
    return;
  }
  const interaction = prototypeInteractions[id].find(item => item.trigger.type === "ON_CLICK");
  runActions(interaction.actions, target);
});

function* ancestorNodes(element) {
  for (let node = element; node && node !== document.body; node = node.parentElement) yield node;
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !overlay.hidden) closeOverlay();
  if (event.key === " " && event.target.matches('a[href], [role="button"], [role="checkbox"]')) {
    event.preventDefault();
    event.target.click();
  } else if (event.key === "Enter" && event.target.matches('[role="button"], [role="checkbox"]')) {
    event.preventDefault();
    event.target.click();
  }
  if (event.key !== "Tab" || overlay.hidden) return;
  const items = [...overlay.querySelectorAll('button:not(:disabled), a[href], input, [tabindex="0"]')];
  if (!items.length) return;
  const first = items[0];
  const last = items.at(-1);
  if ((!event.shiftKey && document.activeElement === last) || (event.shiftKey && document.activeElement === first)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
});

function resize() {
  document.documentElement.style.setProperty("--scale", Math.min(1, window.innerWidth / 390));
}

window.addEventListener("resize", resize);
window.addEventListener("popstate", () => render(readRoute()));
resize();
render(readRoute());
