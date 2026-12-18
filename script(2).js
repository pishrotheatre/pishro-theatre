"use strict";

/* =========================================================
   PISHRO THEATRE
   Frontend application + local data adapter
   ========================================================= */

const $ = (id) => document.getElementById(id);
const DB_KEY = "pishro_theatre_v1";
const SESSION_KEY = "pishro_session_v1";

let currentUser = null;
let authMode = "login";
let supabaseClient = null;
let toastTimer = null;

/*
  اتصال Supabase:
  پس از ساخت پروژه، اطلاعات واقعی را در این متغیر قرار بده.
  تا آن زمان برنامه به‌صورت محلی کار می‌کند.
*/
const SUPABASE_CONFIG = window.PISHRO_SUPABASE_CONFIG || null;

if (
  SUPABASE_CONFIG &&
  SUPABASE_CONFIG.url &&
  SUPABASE_CONFIG.anonKey &&
  window.supabase
) {
  supabaseClient = window.supabase.createClient(
    SUPABASE_CONFIG.url,
    SUPABASE_CONFIG.anonKey
  );
}

/* -------------------- DATA -------------------- */

function emptyDatabase() {
  return {
    users: [],
    profiles: [],
    groups: [],
    plays: [],
    posts: [],
    events: [],
    museum: [],
    academy: [],
    honors: [],
    collaborations: [],
    notifications: []
  };
}

function getDatabase() {
  try {
    const saved = localStorage.getItem(DB_KEY);
    if (!saved) return emptyDatabase();

    const parsed = JSON.parse(saved);
    const empty = emptyDatabase();

    Object.keys(empty).forEach(key => {
      if (!Array.isArray(parsed[key])) parsed[key] = [];
    });

    return parsed;
  } catch (error) {
    console.error("Database read error:", error);
    return emptyDatabase();
  }
}

function saveDatabase(data) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(data));
    return true;
  } catch (error) {
    console.error("Database save error:", error);
    showToast("ذخیره اطلاعات انجام نشد. ممکن است فضای مرورگر کافی نباشد.");
    return false;
  }
}

function uid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : "p-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}

function now() {
  return new Date().toISOString();
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function getInitials(name) {
  const parts = String(name || "P").trim().split(/\s+/);
  return escapeHTML(parts.slice(0, 2).map(p => p[0] || "").join(""));
}

function currentProfile() {
  if (!currentUser) return null;
  return getDatabase().profiles.find(p => p.userId === currentUser.id) || null;
}

function displayName(profile) {
  if (!profile) return "هنرمند پیشرو";
  return profile.stageName ||
    [profile.firstName, profile.lastName].filter(Boolean).join(" ") ||
    "هنرمند پیشرو";
}

/* -------------------- NOTIFICATIONS -------------------- */

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("show");
  }, 3200);
}

/* -------------------- NAVIGATION -------------------- */

const PUBLIC_PAGES = [
  "home", "artists", "talent", "groups", "network",
  "events", "museum", "academy", "honors", "about",
  "auth", "groupDetail"
];

const PROTECTED_PAGES = [
  "dashboard", "profile", "newGroup", "newPlay",
  "eventForm", "museumForm", "courseForm", "honorForm"
];

function showPage(pageId) {
  const target = $(pageId);
  if (!target) {
    showToast("این بخش هنوز در دسترس نیست.");
    return;
  }

  if (PROTECTED_PAGES.includes(pageId) && !currentUser) {
    showToast("برای دسترسی ابتدا وارد حساب خودت شو.");
    showPage("auth");
    return;
  }

  document.querySelectorAll(".page").forEach(page => {
    page.classList.remove("active");
  });

  target.classList.add("active");

  document.querySelectorAll(".nav-link").forEach(link => {
    link.classList.toggle(
      "active",
      link.getAttribute("href") === "#" + pageId
    );
  });

  const nav = $("navigation");
  const toggle = $("menuToggle");

  if (nav) nav.classList.remove("open");
  if (toggle) toggle.setAttribute("aria-expanded", "false");

  window.scrollTo({ top: 0, behavior: "smooth" });

  if (pageId === "artists") renderArtists();
  if (pageId === "talent") renderTalent();
  if (pageId === "groups") renderGroups();
  if (pageId === "network") renderFeed();
  if (pageId === "events") renderEvents();
  if (pageId === "museum") renderMuseum();
  if (pageId === "academy") renderAcademy();
  if (pageId === "honors") renderHonors();
  if (pageId === "dashboard") renderDashboard();
}

function toggleMenu() {
  const nav = $("navigation");
  const toggle = $("menuToggle");
  if (!nav) return;

  nav.classList.toggle("open");
  toggle?.setAttribute(
    "aria-expanded",
    nav.classList.contains("open") ? "true" : "false"
  );
}

function openProtectedPage(pageId) {
  if (!currentUser) {
    showToast("برای استفاده از این امکان وارد حساب شو.");
    showPage("auth");
    return;
  }

  if (pageId === "profile") {
    showPage("dashboard");
    showDashboardTab("profile");
    return;
  }

  showPage(pageId);

  if (pageId === "newPlay") populateGroupSelect();
}

/* -------------------- AUTHENTICATION -------------------- */

function setAuthMode(mode, button) {
  authMode = mode;

  document.querySelectorAll(".auth-tabs button").forEach(tab => {
    tab.classList.remove("active");
  });

  if (button) button.classList.add("active");

  const submit = $("authSubmit");
  const password = $("authPassword");

  if (submit) {
    submit.textContent = mode === "signup"
      ? "ساخت حساب کاربری"
      : "ورود به پیشرو";
  }

  if (password) {
    password.autocomplete = mode === "signup"
      ? "new-password"
      : "current-password";
  }
}

async function handleAuth(event) {
  event.preventDefault();

  const email = $("authEmail")?.value.trim().toLowerCase();
  const password = $("authPassword")?.value;

  if (!email || !password) {
    showToast("ایمیل و رمز عبور را وارد کن.");
    return;
  }

  if (password.length < 8) {
    showToast("رمز عبور باید حداقل ۸ کاراکتر باشد.");
    return;
  }

  const submit = $("authSubmit");
  if (submit) {
    submit.disabled = true;
    submit.textContent = "لطفاً صبر کن...";
  }

  try {
    if (supabaseClient) {
      await handleSupabaseAuth(email, password);
    } else {
      handleLocalAuth(email, password);
    }
  } catch (error) {
    console.error(error);
    showToast(error.message || "ورود یا ثبت‌نام ناموفق بود.");
  } finally {
    if (submit) {
      submit.disabled = false;
      submit.textContent = authMode === "signup"
        ? "ساخت حساب کاربری"
        : "ورود به پیشرو";
    }
  }
}

async function handleSupabaseAuth(email, password) {
  if (authMode === "signup") {
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password
    });

    if (error) throw error;

    if (data.user) {
      currentUser = {
        id: data.user.id,
        email: data.user.email,
        role: "member"
      };
    }

    if (!data.session) {
      showToast("حساب ساخته شد. ایمیلت را برای تأیید بررسی کن.");
      return;
    }
  } else {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    currentUser = {
      id: data.user.id,
      email: data.user.email,
      role: "member"
    };
  }

  localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
  updateAccountArea();
  showPage("dashboard");
  showToast("خوش آمدی!");
}

async function handleLocalAuth(email, password) {
  const db = getDatabase();

  if (authMode === "signup") {
    const exists = db.users.some(user => user.email === email);

    if (exists) {
      showToast("این ایمیل قبلاً ثبت شده است.");
      return;
    }

    const user = {
      id: uid(),
      email,
      password,
      role: "member",
      createdAt: now(),
      emailVerified: false
    };

    db.users.push(user);
    db.profiles.push({
      id: uid(),
      userId: user.id,
      firstName: "",
      lastName: "",
      stageName: "",
      theatreRole: "",
      city: "",
      bio: "",
      avatar: "",
      createdAt: now()
    });

    saveDatabase(db);

    currentUser = {
      id: user.id,
      email: user.email,
      role: user.role
    };

    localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
    updateAccountArea();
    showPage("dashboard");
    showToast("حساب ساخته شد. پروفایل هنری‌ات را تکمیل کن.");
    return;
  }

  const user = db.users.find(
    item => item.email === email && item.password === password
  );

  if (!user) {
    showToast("ایمیل یا رمز عبور صحیح نیست.");
    return;
  }

  currentUser = {
    id: user.id,
    email: user.email,
    role: user.role
  };

  localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
  updateAccountArea();
  showPage("dashboard");
  showToast("با موفقیت وارد شدی.");
}

/*
  توجه امنیتی:
  احراز هویت محلی صرفاً برای نمونه اولیه است.
  رمز عبور در localStorage ذخیره می‌شود و برای انتشار عمومی مناسب نیست.
  نسخه آنلاین باید فقط از Supabase Auth استفاده کند.
*/

async function logout() {
  if (supabaseClient) {
    try {
      await supabaseClient.auth.signOut();
    } catch (error) {
      console.error(error);
    }
  }

  currentUser = null;
  localStorage.removeItem(SESSION_KEY);
  updateAccountArea();
  showPage("home");
  showToast("از حساب خارج شدی.");
}

function restoreSession() {
  try {
    const session = localStorage.getItem(SESSION_KEY);
    if (!session) return;

    currentUser = JSON.parse(session);
    updateAccountArea();
  } catch {
    currentUser = null;
  }
}

function updateAccountArea() {
  const area = $("accountArea");
  if (!area) return;

  if (!currentUser) {
    area.innerHTML = `
      <button class="btn btn-outline btn-small"
        onclick="showPage('auth')">ورود / عضویت</button>`;
    return;
  }

  const profile = currentProfile();

  area.innerHTML = `
    <button class="btn btn-outline btn-small"
      onclick="showPage('dashboard')">
      ${escapeHTML(displayName(profile))}
    </button>`;
}

/* -------------------- ARTIST PROFILE -------------------- */

function saveProfile(event) {
  event.preventDefault();

  if (!currentUser) {
    showToast("ابتدا وارد حساب شو.");
    return;
  }

  const firstName = $("firstName")?.value.trim();
  const lastName = $("lastName")?.value.trim();
  const stageName = $("stageName")?.value.trim();
  const theatreRole = $("theatreRole")?.value;
  const city = $("city")?.value.trim();
  const bio = $("bio")?.value.trim();
  const avatarFile = $("avatar")?.files?.[0];

  if (!firstName || !lastName || !theatreRole || !city) {
    showToast("فیلدهای ضروری پروفایل را تکمیل کن.");
    return;
  }

  const db = getDatabase();
  let profile = db.profiles.find(p => p.userId === currentUser.id);

  if (!profile) {
    profile = {
      id: uid(),
      userId: currentUser.id,
      createdAt: now()
    };
    db.profiles.push(profile);
  }

  Object.assign(profile, {
    firstName,
    lastName,
    stageName,
    theatreRole,
    city,
    bio,
    updatedAt: now()
  });

  if (avatarFile) {
    if (!avatarFile.type.startsWith("image/")) {
      showToast("فایل انتخاب‌شده باید تصویر باشد.");
      return;
    }

    if (avatarFile.size > 2 * 1024 * 1024) {
      showToast("حجم تصویر باید کمتر از ۲ مگابایت باشد.");
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      profile.avatar = reader.result;
      saveDatabase(db);
      updateAccountArea();
      renderDashboard();
      showToast("پروفایل و تصویر ذخیره شدند.");
    };

    reader.onerror = () => showToast("خواندن تصویر ناموفق بود.");
    reader.readAsDataURL(avatarFile);
    return;
  }

  saveDatabase(db);
  updateAccountArea();
  renderDashboard();
  showToast("پروفایل هنری ذخیره شد.");
}

function fillProfileForm() {
  const profile = currentProfile();
  if (!profile) return;

  const fields = {
    firstName: profile.firstName,
    lastName: profile.lastName,
    stageName: profile.stageName,
    theatreRole: profile.theatreRole,
    city: profile.city,
    bio: profile.bio
  };

  Object.entries(fields).forEach(([id, value]) => {
    if ($(id)) $(id).value = value || "";
  });

  const preview = $("avatarPreview");
  if (preview) {
    preview.innerHTML = profile.avatar
      ? `<img src="${profile.avatar}" alt="تصویر پروفایل">`
      : getInitials(displayName(profile));
  }
}

function isProfileComplete(profile) {
  return !!(
    profile &&
    profile.firstName &&
    profile.lastName &&
    profile.theatreRole &&
    profile.city
  );
}

/* -------------------- DASHBOARD -------------------- */

function showDashboardTab(tabId, button) {
  const dashboard = $("dashboard");
  if (!dashboard) return;

  dashboard.querySelectorAll(".dash-panel").forEach(panel => {
    panel.classList.remove("active");
  });

  dashboard.querySelectorAll(".dash-link").forEach(link => {
    link.classList.remove("active");
  });

  const target = $(tabId);
  if (target) target.classList.add("active");

  if (button) {
    button.classList.add("active");
  } else {
    const matching = [...dashboard.querySelectorAll(".dash-link")]
      .find(link => link.getAttribute("onclick")?.includes(`'${tabId}'`));
    matching?.classList.add("active");
  }

  if (tabId === "profile") fillProfileForm();
  if (tabId === "myWorks") renderMyWorks();
  if (tabId === "myGroup") renderMyGroup();
  if (tabId === "collaborations") renderCollaborations();
  if (tabId === "notifications") renderNotifications();
}

function renderDashboard() {
  if (!currentUser) return;

  const db = getDatabase();
  const profile = currentProfile();

  fillProfileForm();

  const complete = isProfileComplete(profile);
  const status = $("profileStatus");

  if (status) {
    status.textContent = complete ? "پروفایل تکمیل‌شده" : "پروفایل ناقص";
  }

  const myWorks = db.plays.filter(play => play.createdBy === currentUser.id);
  const myRequests = db.collaborations.filter(item =>
    item.toUser === currentUser.id || item.fromUser === currentUser.id
  );
  const myNotifications = db.notifications.filter(
    item => item.userId === currentUser.id
  );

  if ($("myWorksCount")) $("myWorksCount").textContent = myWorks.length;
  if ($("myRequestsCount")) $("myRequestsCount").textContent = myRequests.length;
  if ($("myNotificationsCount")) $("myNotificationsCount").textContent = myNotifications.length;
  if ($("accountEmail")) $("accountEmail").textContent = currentUser.email;
  if ($("accountRole")) $("accountRole").textContent = "نقش حساب: " + currentUser.role;

  renderMyWorks();
  renderMyGroup();
  renderCollaborations();
  renderNotifications();
}

function renderMyWorks() {
  const box = $("myWorksList");
  if (!box || !currentUser) return;

  const works = getDatabase().plays.filter(
    play => play.createdBy === currentUser.id
  );

  box.innerHTML = works.length
    ? works.map(play => `
      <article class="work-item">
        <h3>${escapeHTML(play.title)}</h3>
        <p>${escapeHTML(play.director || "کارگردان ثبت نشده")}</p>
      </article>`).join("")
    : `<div class="panel muted">هنوز اثری ثبت نکرده‌ای.</div>`;
}

function renderMyGroup() {
  const box = $("myGroupContent");
  if (!box || !currentUser) return;

  const group = getDatabase().groups.find(
    item => item.ownerId === currentUser.id
  );

  box.innerHTML = group
    ? `<h3>${escapeHTML(group.name)}</h3>
       <p>${escapeHTML(group.city)}</p>
       <p class="muted">${escapeHTML(group.description)}</p>
       <button class="btn btn-outline btn-small"
         onclick="openGroup('${group.id}')">مشاهده گروه</button>`
    : `<p class="muted">هنوز گروهی ثبت نکرده‌ای.</p>`;
}

function renderCollaborations() {
  const box = $("collaborationList");
  if (!box || !currentUser) return;

  const items = getDatabase().collaborations.filter(item =>
    item.toUser === currentUser.id || item.fromUser === currentUser.id
  );

  box.innerHTML = items.length
    ? items.map(item => `
      <article class="work-item">
        <h3>${escapeHTML(item.title || "درخواست همکاری")}</h3>
        <p>${escapeHTML(item.message || "")}</p>
        <p class="muted">وضعیت: ${escapeHTML(item.status || "در انتظار")}</p>
        ${item.toUser === currentUser.id && item.status === "pending" ? `
          <button class="btn btn-gold btn-small"
            onclick="respondCollaboration('${item.id}','accepted')">پذیرش</button>
          <button class="btn btn-outline btn-small"
            onclick="respondCollaboration('${item.id}','rejected')">رد درخواست</button>` : ""}
      </article>`).join("")
    : `<div class="panel muted">درخواستی برای همکاری وجود ندارد.</div>`;
}

function renderNotifications() {
  const box = $("notificationList");
  if (!box || !currentUser) return;

  const items = getDatabase().notifications
    .filter(item => item.userId === currentUser.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  box.innerHTML = items.length
    ? items.map(item => `
      <article class="work-item">
        <p>${escapeHTML(item.message)}</p>
        <small class="muted">${new Date(item.createdAt).toLocaleDateString("fa-IR")}</small>
      </article>`).join("")
    : `<div class="panel muted">اعلان تازه‌ای نداری.</div>`;
}

/* -------------------- GROUPS -------------------- */

function createGroup(event) {
  event.preventDefault();

  if (!currentUser) {
    showToast("برای ثبت گروه وارد حساب شو.");
    return;
  }

  const profile = currentProfile();
  if (!isProfileComplete(profile)) {
    showToast("ابتدا پروفایل هنری خود را تکمیل کن.");
    showDashboardTab("profile");
    showPage("dashboard");
    return;
  }

  const name = $("newGroupName")?.value.trim();
  const city = $("newGroupCity")?.value.trim();
  const field = $("newGroupField")?.value.trim();
  const description = $("newGroupDescription")?.value.trim();

  if (!name || !city || !description) {
    showToast("اطلاعات ضروری گروه را وارد کن.");
    return;
  }

  const db = getDatabase();

  const group = {
    id: uid(),
    name,
    city,
    field,
    description,
    ownerId: currentUser.id,
    ownerName: displayName(profile),
    members: [currentUser.id],
    createdAt: now(),
    status: "published"
  };

  db.groups.push(group);

  if (!saveDatabase(db)) return;

  $("newGroupForm")?.reset();
  renderGroups();
  renderDashboard();
  showToast("گروه با موفقیت ثبت شد.");
  showPage("groups");
}

function renderGroups() {
  const box = $("groupsList");
  const homeBox = $("homeGroups");
  const db = getDatabase();

  const query = ($("groupSearch")?.value || "").trim().toLowerCase();

  const groups = db.groups.filter(group => {
    const text = `${group.name} ${group.city} ${group.field || ""}`.toLowerCase();
    return text.includes(query);
  });

  const html = groups.length
    ? groups.map(group => groupCard(group)).join("")
    : `<div class="panel muted">هنوز گروهی ثبت نشده است.</div>`;

  if (box) box.innerHTML = html;
  if (homeBox) {
    homeBox.innerHTML = db.groups.slice(0, 3).map(groupCard).join("") ||
      `<div class="panel muted">به‌زودی گروه‌های نمایشی اینجا معرفی می‌شوند.</div>`;
  }

  populateGroupSelect();
}

function groupCard(group) {
  return `
    <article class="group-card">
      <span class="section-kicker">THEATRE COMPANY</span>
      <h3>${escapeHTML(group.name)}</h3>
      <span class="muted">${escapeHTML(group.city)}</span>
      <p class="card-description">${escapeHTML(group.description)}</p>
      <div class="card-meta">${escapeHTML(group.field || "گروه نمایشی")}</div>
      <button class="card-action" onclick="openGroup('${group.id}')">مشاهده گروه ←</button>
    </article>`;
}

function searchGroups() {
  renderGroups();
}

function populateGroupSelect() {
  const select = $("playGroup");
  if (!select) return;

  const groups = getDatabase().groups;
  const previous = select.value;

  select.innerHTML = `<option value="">انتخاب گروه</option>` +
    groups.map(group =>
      `<option value="${group.id}">${escapeHTML(group.name)}</option>`
    ).join("");

  if (previous) select.value = previous;
}

function openGroup(groupId) {
  const group = getDatabase().groups.find(item => item.id === groupId);
  const box = $("groupDetailContent");

  if (!group || !box) {
    showToast("گروه موردنظر پیدا نشد.");
    return;
  }

  const db = getDatabase();
  const works = db.plays.filter(play => play.groupId === groupId);
  const isMember = currentUser && group.members.includes(currentUser.id);

  box.innerHTML = `
    <div class="page-hero">
      <span class="section-kicker">THEATRE COMPANY</span>
      <h1>${escapeHTML(group.name)}</h1>
      <p>${escapeHTML(group.city)} · ${escapeHTML(group.field || "گروه نمایشی")}</p>
    </div>
    <div class="section-wrap">
      <div class="panel">
        <h2>درباره گروه</h2>
        <p>${escapeHTML(group.description)}</p>
        <p class="muted">سرپرست: ${escapeHTML(group.ownerName || "ثبت نشده")}</p>
        <p class="muted">تعداد اعضا: ${group.members.length}</p>
        ${currentUser && !isMember && group.ownerId !== currentUser.id
          ? `<button class="btn btn-gold" onclick="requestGroupMembership('${group.id}')">درخواست عضویت</button>`
          : ""}
        ${isMember ? `<span class="status-chip">عضو گروه هستی</span>` : ""}
      </div>
      <h2 style="margin:35px 0 20px">آثار گروه</h2>
      <div class="work-list">
        ${works.length ? works.map(play => `
          <article class="work-item">
            <h3>${escapeHTML(play.title)}</h3>
            <p>${escapeHTML(play.director || "")}</p>
            <p>${escapeHTML(play.summary || "")}</p>
          </article>`).join("") : `<div class="panel muted">هنوز اثری برای این گروه ثبت نشده است.</div>`}
      </div>
    </div>`;

  showPage("groupDetail");
}

function requestGroupMembership(groupId) {
  if (!currentUser) {
    showPage("auth");
    return;
  }

  const db = getDatabase();
  const group = db.groups.find(item => item.id === groupId);

  if (!group) return;

  if (group.members.includes(currentUser.id)) {
    showToast("عضو این گروه هستی.");
    return;
  }

  const alreadyRequested = db.collaborations.some(item =>
    item.groupId === groupId &&
    item.fromUser === currentUser.id &&
    item.status === "pending"
  );

  if (alreadyRequested) {
    showToast("درخواست قبلی هنوز بررسی نشده است.");
    return;
  }

  db.collaborations.push({
    id: uid(),
    groupId,
    fromUser: currentUser.id,
    toUser: group.ownerId,
    title: "درخواست عضویت در " + group.name,
    message: "یک هنرمند درخواست عضویت در گروه شما را ثبت کرده است.",
    status: "pending",
    createdAt: now()
  });

  db.notifications.push({
    id: uid(),
    userId: group.ownerId,
    message: "درخواست عضویت جدید برای گروه " + group.name,
    createdAt: now()
  });

  saveDatabase(db);
  showToast("درخواست عضویت ثبت شد.");
}

function respondCollaboration(id, response) {
  const db = getDatabase();
  const item = db.collaborations.find(c => c.id === id);

  if (!item || item.toUser !== currentUser?.id) return;

  item.status = response;

  if (response === "accepted" && item.groupId) {
    const group = db.groups.find(g => g.id === item.groupId);
    if (group && !group.members.includes(item.fromUser)) {
      group.members.push(item.fromUser);
    }
  }

  db.notifications.push({
    id: uid(),
    userId: item.fromUser,
    message: response === "accepted"
      ? "درخواست همکاری شما پذیرفته شد."
      : "درخواست همکاری شما رد شد.",
    createdAt: now()
  });

  saveDatabase(db);
  renderCollaborations();
  showToast("وضعیت درخواست به‌روزرسانی شد.");
}

/* -------------------- PLAYS -------------------- */

function createPlay(event) {
  event.preventDefault();

  if (!currentUser) {
    showPage("auth");
    return;
  }

  const profile = currentProfile();
  if (!isProfileComplete(profile)) {
    showToast("ابتدا پروفایل هنری خود را کامل کن.");
    showPage("dashboard");
    showDashboardTab("profile");
    return;
  }

  const title = $("playTitle")?.value.trim();
  const writer = $("playWriter")?.value.trim();
  const director = $("playDirector")?.value.trim();
  const groupId = $("playGroup")?.value;
  const summary = $("playSummary")?.value.trim();
  const posterFile = $("playPoster")?.files?.[0];

  if (!title || !groupId || !summary) {
    showToast("عنوان، گروه و خلاصه اثر ضروری هستند.");
    return;
  }

  const db = getDatabase();
  const group = db.groups.find(item => item.id === groupId);

  if (!group) {
    showToast("گروه انتخاب‌شده معتبر نیست.");
    return;
  }

  if (group.ownerId !== currentUser.id) {
    showToast("فقط سرپرست گروه می‌تواند اثر را ثبت کند.");
    return;
  }

  const savePlay = (poster = "") => {
    db.plays.push({
      id: uid(),
      title,
      writer,
      director,
      groupId,
      groupName: group.name,
      summary,
      poster,
      createdBy: currentUser.id,
      createdAt: now(),
      status: "published"
    });

    if (!saveDatabase(db)) return;

    $("newPlayForm")?.reset();
    renderDashboard();
    renderGroups();
    showToast("اثر نمایشی ثبت شد.");
    showPage("dashboard");
    showDashboardTab("myWorks");
  };

  if (posterFile) {
    if (!posterFile.type.startsWith("image/")) {
      showToast("پوستر باید فایل تصویری باشد.");
      return;
    }

    if (posterFile.size > 2 * 1024 * 1024) {
      showToast("حجم پوستر باید کمتر از ۲ مگابایت باشد.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => savePlay(reader.result);
    reader.onerror = () => showToast("خواندن پوستر ناموفق بود.");
    reader.readAsDataURL(posterFile);
  } else {
    savePlay();
  }
}

/* -------------------- ARTISTS -------------------- */

function renderArtists() {
  const box = $("artistsList");
  const homeBox = $("homeArtists");
  const db = getDatabase();

  const query = ($("artistSearch")?.value || "").trim().toLowerCase();
  const role = $("artistRoleFilter")?.value || "";

  const profiles = db.profiles.filter(profile => {
    const fullText = [
      profile.firstName,
      profile.lastName,
      profile.stageName,
      profile.theatreRole,
      profile.city,
      profile.bio
    ].join(" ").toLowerCase();

    return isProfileComplete(profile) &&
      fullText.includes(query) &&
      (!role || profile.theatreRole === role);
  });

  const html = profiles.length
    ? profiles.map(artistCard).join("")
    : `<div class="panel muted">هنرمندی با این مشخصات پیدا نشد.</div>`;

  if (box) box.innerHTML = html;
  if (homeBox) {
    homeBox.innerHTML = db.profiles
      .filter(isProfileComplete)
      .slice(0, 3)
      .map(artistCard)
      .join("") ||
      `<div class="panel muted">هنوز هنرمندی معرفی نشده است.</div>`;
  }
}

function artistCard(profile) {
  const avatar = profile.avatar
    ? `<img src="${profile.avatar}" alt="${escapeHTML(displayName(profile))}">`
    : getInitials(displayName(profile));

  return `
    <article class="artist-card">
      <div class="artist-avatar">${avatar}</div>
      <h3>${escapeHTML(displayName(profile))}</h3>
      <span class="muted">${escapeHTML(profile.theatreRole)}</span>
      <div class="card-meta">${escapeHTML(profile.city)}</div>
      <p class="card-description">${escapeHTML(profile.bio || "هنرمند جامعه پیشرو")}</p>
      <button class="card-action" onclick="viewArtist('${profile.id}')">مشاهده هویت هنری ←</button>
    </article>`;
}

function viewArtist(profileId) {
  const profile = getDatabase().profiles.find(p => p.id === profileId);
  if (!profile) return;

  const modal = $("modalContent");
  const backdrop = $("modalBackdrop");
  if (!modal || !backdrop) return;

  modal.innerHTML = `
    <div class="artist-avatar">
      ${profile.avatar
        ? `<img src="${profile.avatar}" alt="">`
        : getInitials(displayName(profile))}
    </div>
    <span class="section-kicker">ARTISTIC IDENTITY</span>
    <h2>${escapeHTML(displayName(profile))}</h2>
    <p class="card-meta">${escapeHTML(profile.theatreRole)} · ${escapeHTML(profile.city)}</p>
    <p>${escapeHTML(profile.bio || "اطلاعات بیشتری ثبت نشده است.")}</p>
    ${currentUser && currentUser.id !== profile.userId
      ? `<button class="btn btn-gold" onclick="sendCollaboration('${profile.userId}')">درخواست همکاری</button>`
      : ""}
    <button class="btn btn-outline" onclick="closeModal()">بستن</button>`;

  backdrop.classList.add("open");
}

function closeModal(event) {
  if (event && event.target !== $("modalBackdrop")) return;
  $("modalBackdrop")?.classList.remove("open");
}

function sendCollaboration(targetUserId) {
  if (!currentUser) {
    closeModal();
    showPage("auth");
    return;
  }

  if (targetUserId === currentUser.id) {
    showToast("نمی‌توانی برای خودت درخواست بفرستی.");
    return;
  }

  const db = getDatabase();

  db.collaborations.push({
    id: uid(),
    fromUser: currentUser.id,
    toUser: targetUserId,
    title: "درخواست همکاری هنری",
    message: displayName(currentProfile()) + " درخواست همکاری هنری ارسال کرده است.",
    status: "pending",
    createdAt: now()
  });

  db.notifications.push({
    id: uid(),
    userId: targetUserId,
    message: "یک درخواست همکاری هنری جدید دریافت کردی.",
    createdAt: now()
  });

  saveDatabase(db);
  closeModal();
  showToast("درخواست همکاری ارسال شد.");
}

/* -------------------- TALENT DATABASE -------------------- */

function renderTalent() {
  const box = $("talentList");
  if (!box) return;

  const query = ($("talentSearch")?.value || "").trim().toLowerCase();
  const city = $("talentCity")?.value || "";
  const db = getDatabase();

  const cities = [...new Set(
    db.profiles.filter(isProfileComplete).map(p => p.city)
  )].sort();

  const citySelect = $("talentCity");
  if (citySelect) {
    const previous = citySelect.value;
    citySelect.innerHTML = `<option value="">همه شهرها</option>` +
      cities.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join("");
    citySelect.value = previous;
  }

  const profiles = db.profiles.filter(profile => {
    const text = [
      profile.firstName, profile.lastName, profile.stageName,
      profile.theatreRole, profile.city, profile.bio
    ].join(" ").toLowerCase();

    return isProfileComplete(profile) &&
      text.includes(query) &&
      (!city || profile.city === city);
  });

  box.innerHTML = profiles.length
    ? profiles.map(artistCard).join("")
    : `<div class="panel muted">استعدادی با این مشخصات ثبت نشده است.</div>`;
}

/* -------------------- NETWORK FEED -------------------- */

function createPost(event) {
  event.preventDefault();

  if (!currentUser) {
    showPage("auth");
    return;
  }

  const content = $("postContent")?.value.trim();
  if (!content) {
    showToast("متن مطلب را بنویس.");
    return;
  }

  const profile = currentProfile();
  if (!isProfileComplete(profile)) {
    showToast("برای انتشار مطلب ابتدا پروفایل هنری‌ات را تکمیل کن.");
    showPage("dashboard");
    showDashboardTab("profile");
    return;
  }

  const db = getDatabase();

  db.posts.push({
    id: uid(),
    userId: currentUser.id,
    author: displayName(profile),
    role: profile.theatreRole,
    content,
    createdAt: now()
  });

  saveDatabase(db);
  $("postContent").value = "";
  renderFeed();
  showToast("مطلب منتشر شد.");
}

function renderFeed() {
  const box = $("feedList");
  if (!box) return;

  const posts = getDatabase().posts
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  box.innerHTML = posts.length
    ? posts.map(post => `
      <article class="feed-post">
        <strong>${escapeHTML(post.author)}</strong>
        <span class="muted"> · ${escapeHTML(post.role || "عضو پیشرو")}</span>
        <p>${escapeHTML(post.content)}</p>
        <small class="muted">${new Date(post.createdAt).toLocaleDateString("fa-IR")}</small>
      </article>`).join("")
    : `<div class="panel muted">هنوز مطلبی منتشر نشده است.</div>`;
}

/* -------------------- EVENTS / MUSEUM / ACADEMY / HONORS -------------------- */

function submitContent(event, collection) {
  event.preventDefault();

  if (!currentUser) {
    showPage("auth");
    return;
  }

  const profile = currentProfile();
  if (!isProfileComplete(profile)) {
    showToast("ابتدا پروفایل هنری‌ات را تکمیل کن.");
    showPage("dashboard");
    showDashboardTab("profile");
    return;
  }

  const form = event.target;
  const formData = new FormData(form);
  const item = Object.fromEntries(formData.entries());

  const db = getDatabase();
  const collectionMap = {
    events: "events",
    museum: "museum",
    academy: "academy",
    honors: "honors"
  };

  const key = collectionMap[collection];
  if (!key) return;

  db[key].push({
    id: uid(),
    ...item,
    createdBy: currentUser.id,
    author: displayName(profile),
    createdAt: now(),
    status: "published"
  });

  saveDatabase(db);
  form.reset();
  showToast("اطلاعات با موفقیت ثبت شد.");
  showPage(collection);
}

function contentCard(item, kind) {
  const description = item.description || "";
  const date = item.date || item.year || "";

  return `
    <article class="${kind}-card">
      <span class="section-kicker">${escapeHTML(item.type || kind)}</span>
      <h3>${escapeHTML(item.title || "بدون عنوان")}</h3>
      <p class="card-description">${escapeHTML(description)}</p>
      ${date ? `<div class="card-meta">${escapeHTML(date)}</div>` : ""}
      ${item.city ? `<div class="muted">${escapeHTML(item.city)}</div>` : ""}
      ${item.teacher ? `<div class="muted">مدرس: ${escapeHTML(item.teacher)}</div>` : ""}
      ${item.recipient ? `<div class="muted">دریافت‌کننده: ${escapeHTML(item.recipient)}</div>` : ""}
      <small class="muted">ثبت‌کننده: ${escapeHTML(item.author || "پیشرو")}</small>
    </article>`;
}

function renderEvents() {
  const box = $("eventsList");
  if (!box) return;

  const type = $("eventTypeFilter")?.value || "";
  const items = getDatabase().events.filter(item => !type || item.type === type);

  box.innerHTML = items.length
    ? items.map(item => contentCard(item, "event")).join("")
    : `<div class="panel muted">رویدادی برای نمایش ثبت نشده است.</div>`;
}

function renderMuseum() {
  const box = $("museumList");
  if (!box) return;

  const type = $("museumType")?.value || "";
  const items = getDatabase().museum.filter(item => !type || item.type === type);

  box.innerHTML = items.length
    ? items.map(item => contentCard(item, "museum")).join("")
    : `<div class="panel muted">هنوز سندی به موزه اضافه نشده است.</div>`;
}

function renderAcademy() {
  const box = $("academyList");
  if (!box) return;

  const type = $("academyType")?.value || "";
  const items = getDatabase().academy.filter(item => !type || item.type === type);

  box.innerHTML = items.length
    ? items.map(item => contentCard(item, "course")).join("")
    : `<div class="panel muted">دوره‌ای برای نمایش ثبت نشده است.</div>`;
}

function renderHonors() {
  const box = $("honorsList");
  if (!box) return;

  const query = ($("honorSearch")?.value || "").trim().toLowerCase();
  const items = getDatabase().honors.filter(item =>
    `${item.title} ${item.recipient} ${item.event} ${item.year}`
      .toLowerCase().includes(query)
  );

  box.innerHTML = items.length
    ? items.map(item => contentCard(item, "honor")).join("")
    : `<div class="panel muted">افتخاری با این مشخصات ثبت نشده است.</div>`;
}

/* -------------------- ADMIN / PERMISSIONS -------------------- */

/*
  نقش‌های پلتفرم:
  super_admin: مدیریت کامل
  admin: مدیریت محتوا و اعضا
  editor: بررسی و انتشار محتوا
  group_manager: مدیریت گروه
  member: عضو عادی
  visitor: بازدیدکننده

  این کنترل‌های فرانت‌اند به‌تنهایی امنیت ایجاد نمی‌کنند.
  مجوزهای واقعی باید در Supabase RLS تعریف شوند.
*/

function hasRole(...roles) {
  return !!currentUser && roles.includes(currentUser.role);
}

function canManagePlatform() {
  return hasRole("super_admin", "admin");
}

function setUserRole(userId, role) {
  if (!hasRole("super_admin")) {
    showToast("فقط مدیر ارشد اجازه تغییر نقش دارد.");
    return false;
  }

  const allowed = [
    "super_admin", "admin", "editor",
    "group_manager", "member", "visitor"
  ];

  if (!allowed.includes(role)) return false;

  const db = getDatabase();
  const user = db.users.find(item => item.id === userId);
  if (!user) return false;

  user.role = role;
  saveDatabase(db);
  showToast("نقش کاربر تغییر کرد.");
  return true;
}

/* -------------------- INITIALIZATION -------------------- */

function initializeApp() {
  restoreSession();

  if (supabaseClient) {
    supabaseClient.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error(error);
        return;
      }

      if (data.session?.user) {
        currentUser = {
          id: data.session.user.id,
          email: data.session.user.email,
          role: "member"
        };

        localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
        updateAccountArea();
      }
    });
  }

  renderGroups();
  renderArtists();
  renderTalent();
  renderFeed();
  renderEvents();
  renderMuseum();
  renderAcademy();
  renderHonors();

  if (currentUser) {
    renderDashboard();
  }

  const loader = $("pageLoader");
  if (loader) {
    setTimeout(() => loader.classList.add("hidden"), 250);
  }
}

document.addEventListener("DOMContentLoaded", initializeApp);