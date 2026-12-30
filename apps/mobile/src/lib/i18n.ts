import { useSyncExternalStore } from "react";
import { I18nManager, Platform } from "react-native";
import { getLocales } from "expo-localization";
import { reloadAppAsync } from "expo";
import "expo-sqlite/localStorage/install";

const en = {
  tagline: "Remember what was said, with the sentence that proves it.",
  welcome1: "Record a conversation", welcome1b: "With the screen locked, and no bot in the meeting.",
  welcome2: "Get the notes and tasks", welcome2b: "Every decision and task opens the sentence it came from.",
  welcome3: "Ask anything", welcome3b: "If the answer was never said, the app tells you so.",
  getStarted: "Create an account", haveAccount: "I have an account",
  email: "Email", password: "Password", passwordHint: "At least 10 characters", name: "Your name", signIn: "Sign in", signUp: "Create account", signOut: "Sign out",
  forgot: "Forgot your password?", resetSent: "If this email has an account, a reset link is on its way.", confirmSent: "Open the link we sent to your email, then sign in here.",
  newPassword: "New password", savePassword: "Save password", agree: "By creating an account you agree to the", and: "and the",
  privacy: "Privacy policy", terms: "Terms of use",
  consentTitle: "Before your first recording", consent1: "Your audio is sent to be turned into text, then deleted. You can choose to keep it for a session.",
  consent2: "Text is processed by Cloudflare or Groq, or by our team's computer when both are unavailable.", consent3: "Your data is never sold or used to train AI.",
  consentAgree: "I agree", consentLater: "Not now",
  memories: "Memories", ask: "Ask", tasks: "Tasks", settings: "Settings",
  personal: "Personal", business: "Business", workspace: "Workspace", newWorkspace: "New business workspace", workspaceName: "Company or project name", create: "Create", rename: "Rename", deleteWorkspace: "Delete workspace",
  deleteWorkspaceConfirm: "This deletes every session, note and task in it. This cannot be undone.", workspacesInfo: "Each workspace is separate. Search, answers and AI assistants never mix them.",
  record: "Record", recordTitle: "New recording", everyoneAgrees: "Everyone here knows and agrees to be recorded", keepAudio: "Keep the audio", keepAudioInfo: "Off: the audio is deleted once its text is saved.",
  callsInfo: "Phones do not let apps record inside a call. Put the call on speaker and record it with another device.",
  spoken: "Spoken language", auto: "Automatic", arabic: "Arabic", english: "English", people: "How many people talk?", autoShort: "Auto", peopleInfo: "Choosing the number helps tell them apart.", start: "Start recording", pause: "Pause", resume: "Resume", stop: "Finish", discard: "Discard", discardConfirm: "Discard this recording? It will be lost.",
  recording: "Recording", paused: "Paused", interrupted: "Another app or a call took the microphone.", canLock: "You can lock the phone. Recording continues.",
  micDenied: "Allow the microphone in your phone's settings to record.", openSettings: "Open settings",
  upload: "Import audio", everyoneAgreed: "Everyone in this recording knew and agreed to be recorded", addFile: "Add this file", search: "Search what was said", inSummaries: "In summaries", inTranscripts: "In what was said", noResults: "Nothing found in this workspace.", noMemories: "No memories yet", noMemoriesInfo: "Record a conversation or import an audio file to start.",
  untitled: "Untitled", today: "Today", yesterday: "Yesterday",
  prepare: "Removing silence", uploading: "Uploading", transcribe: "Turning speech into text", tellingApart: "Telling speakers apart", analyze: "Writing notes", embed: "Getting ready for search", queued: "Waiting its turn",
  waitingOffline: "Waiting for the internet. Your recording is safe on this phone.", waitingQuota: "Today's free limit is used up. This continues by itself tomorrow.", waitingAi: "The AI service is busy. Trying again shortly.",
  retry: "Try again", processing: "Being processed on another device, or not finished.",
  summary: "Summary", keyPoints: "Key points", decisions: "Decisions", followUps: "Follow-ups", transcript: "Transcript", speaker: "Speaker", speakers: "Speakers", speakerName: "Name of this speaker", whoSaid: "Who said this?", nothingSaid: "No clear speech was found in this recording.",
  audioDeleted: "Audio deleted", audioKept: "Audio kept", play: "Play", pausePlayer: "Pause", closePlayer: "Close player", cannotPlay: "This audio cannot be played now.", edit: "Edit", save: "Save", cancel: "Cancel", delete: "Delete", deleteSession: "Delete session", deleteSessionConfirm: "This deletes its notes, tasks and any kept audio. This cannot be undone.",
  source: "Source", send: "Send", askPlaceholder: "Ask about this workspace", askEmpty: "Ask about anything said here", askEmptyInfo: "Each answer shows where it came from.", ask1: "What did we decide last time?", ask2: "Which tasks are still open?", ask3: "Summarize my latest conversation",
  notFound: "I did not find this in what was said here.", thinking: "Looking through your memories", clearChat: "Clear conversation", clearChatConfirm: "Clear this conversation?",
  open: "Open", done: "Done", addTask: "Add a task", noTasks: "No open tasks", noTasksInfo: "Tasks from your conversations appear here.", due: "Due", overdue: "Overdue", owner: "Owner", dueDate: "Due date (YYYY-MM-DD)", taskTitle: "Task",
  attention: "Needs attention", suggestionTask: "This task is past its date", suggestionDecision: "Decided, but no task followed", dismiss: "Dismiss", makeTask: "Make it a task",
  instinct: "Instinct", instinctInfo: "Get a second, often more accurate transcript by email. The normal notes appear first. When the reply comes, its text replaces ours.",
  instinctAgree: "I agree that every new recording is sent from my Gmail to the address I choose", instinctWarn: "The people in the recording must agree to this too. MEMORA AI cannot delete the copies in your Gmail or with Instinct.",
  instinctOn: "Turn on", instinctOff: "Turn off", instinctNew: "Make a new key", instinctKey: "Your key, shown only now", instinctKeyInfo: "Paste it into the Gmail script. Anyone who has it can read recordings that wait to be sent.",
  instinctSeen: "Gmail last connected", instinctNever: "Gmail is not connected yet. Recordings are not sent until it is.", instinctQuiet: "Gmail has not connected for a while, so new recordings are not sent.", instinctRecord: "This recording will also be emailed to Instinct.",
  instinctWaiting: "Waiting for a better text from Instinct", instinctDone: "Text improved by Instinct",
  aiAccess: "AI access", aiAccessInfo: "Connect an assistant such as Claude. It can only read, and only the workspaces you pick.", aiAddress: "Connection address", copy: "Copy", copied: "Copied", aiHow: "In Claude, open Settings, then Connectors, add a custom connector and paste this address.",
  connected: "Connected assistants", noneConnected: "No assistant is connected.", disconnect: "Stop access", recentReads: "What they read", noReads: "Nothing read yet.",
  language: "Language", languageRestart: "The app restarts to change the language.", usage: "Used today", audioMinutes: "Minutes of audio", questions: "Questions", support: "Contact us", account: "Account",
  deleteAccount: "Delete account", deleteAccountConfirm: "This deletes your account, all notes and any remaining audio. This cannot be undone. Type DELETE to continue.", notConfigured: "This build is not connected to a server yet.",
  loading: "Loading", back: "Back", ok: "OK",
  e_offline: "No internet connection.", e_quota_reached: "Today's free limit is used up. It starts again at 2 AM Cairo time.", e_ai_unavailable: "The AI service is not available now. Try again in a few minutes.",
  e_unreadable_audio: "This audio file cannot be read. Try M4A, MP3 or WAV.", e_audio_missing: "The recording file was not found.", e_upload_failed: "The upload did not go through.", e_consent_required: "Agree to processing first.",
  e_invalid_credentials: "The email or password is not right.", e_email_not_confirmed: "Open the link we sent to your email first.", e_user_already_exists: "This email already has an account.", e_weak_password: "Choose a stronger password.",
  e_over_email_send_rate_limit: "Too many emails were sent. Try again in an hour.", e_internal: "That did not work. Try again.",
};
export type Key = keyof typeof en;

const ar: Record<Key, string> = {
  tagline: "افتكر اللي اتقال، ومعاه الجملة اللي بتثبته.",
  welcome1: "سجّل محادثة", welcome1b: "والموبايل مقفول، ومن غير bot في الاجتماع.",
  welcome2: "خد الملاحظات والمهام", welcome2b: "كل قرار ومهمة بيفتحوا الجملة اللي جم منها.",
  welcome3: "اسأل عن أي حاجة", welcome3b: "لو الإجابة متقالتش، التطبيق هيقولك كده.",
  getStarted: "اعمل حساب", haveAccount: "عندي حساب",
  email: "الإيميل", password: "كلمة السر", passwordHint: "10 حروف على الأقل", name: "اسمك", signIn: "دخول", signUp: "اعمل الحساب", signOut: "خروج",
  forgot: "نسيت كلمة السر؟", resetSent: "لو الإيميل ده له حساب، هيوصله رابط لتغيير كلمة السر.", confirmSent: "افتح الرابط اللي بعتناه على إيميلك، وبعدها ادخل من هنا.",
  newPassword: "كلمة سر جديدة", savePassword: "احفظ كلمة السر", agree: "لما تعمل حساب، إنت موافق على", and: "و",
  privacy: "سياسة الخصوصية", terms: "شروط الاستخدام",
  consentTitle: "قبل أول تسجيل", consent1: "الصوت بيتبعت عشان يتحول لنص، وبعدها بيتمسح. وتقدر تختار تحتفظ بيه لأي جلسة.",
  consent2: "النص بيتعالج عند Cloudflare أو Groq، أو على جهاز فريقنا لو الاتنين مش متاحين.", consent3: "بياناتك مش بتتباع ولا بتستخدم في تدريب الذكاء الاصطناعي.",
  consentAgree: "موافق", consentLater: "مش دلوقتي",
  memories: "الذاكرة", ask: "اسأل", tasks: "المهام", settings: "الإعدادات",
  personal: "شخصي", business: "شغل", workspace: "المساحة", newWorkspace: "مساحة شغل جديدة", workspaceName: "اسم الشركة أو المشروع", create: "إنشاء", rename: "تغيير الاسم", deleteWorkspace: "امسح المساحة",
  deleteWorkspaceConfirm: "ده هيمسح كل الجلسات والملاحظات والمهام اللي فيها، ومش هينفع ترجعها.", workspacesInfo: "كل مساحة منفصلة. البحث والإجابات والمساعدين مش بيخلطوا بينهم.",
  record: "سجّل", recordTitle: "تسجيل جديد", everyoneAgrees: "كل الموجودين عارفين وموافقين على التسجيل", keepAudio: "احتفظ بالصوت", keepAudioInfo: "لو مقفول: الصوت بيتمسح أول ما النص يتحفظ.",
  callsInfo: "الموبايل مش بيسمح للتطبيقات تسجل المكالمة من جواها. افتح السماعة الخارجية وسجّل من جهاز تاني.",
  spoken: "لغة الكلام", auto: "تلقائي", arabic: "عربي", english: "إنجليزي", people: "كام واحد بيتكلم؟", autoShort: "تلقائي", peopleInfo: "لما تختار العدد، التفرقة بينهم بتبقى أدق.", start: "ابدأ التسجيل", pause: "وقفة", resume: "كمّل", stop: "إنهاء", discard: "إلغاء التسجيل", discardConfirm: "تلغي التسجيل ده؟ هيضيع.",
  recording: "بيسجل", paused: "واقف مؤقتًا", interrupted: "مكالمة أو تطبيق تاني أخد الميكروفون.", canLock: "تقدر تقفل الموبايل، والتسجيل هيكمل.",
  micDenied: "اسمح باستخدام الميكروفون من إعدادات الموبايل عشان تسجل.", openSettings: "افتح الإعدادات",
  upload: "استورد ملف صوت", everyoneAgreed: "كل اللي في التسجيل ده كانوا عارفين وموافقين", addFile: "ضيف الملف", search: "ابحث في اللي اتقال", inSummaries: "في الملخصات", inTranscripts: "في الكلام نفسه", noResults: "مفيش نتيجة في المساحة دي.", noMemories: "لسه مفيش ذكريات", noMemoriesInfo: "سجّل محادثة أو استورد ملف صوت عشان تبدأ.",
  untitled: "من غير عنوان", today: "النهارده", yesterday: "امبارح",
  prepare: "بيشيل السكوت", uploading: "بيترفع", transcribe: "بيحوّل الكلام لنص", tellingApart: "بيفرّق بين المتكلمين", analyze: "بيكتب الملاحظات", embed: "بيجهز للبحث", queued: "مستني دوره",
  waitingOffline: "مستني الإنترنت. تسجيلك محفوظ على الموبايل.", waitingQuota: "الحد المجاني بتاع النهارده خلص. هيكمل لوحده بكرة.", waitingAi: "خدمة الذكاء الاصطناعي مشغولة. هنجرب تاني بعد شوية.",
  retry: "جرّب تاني", processing: "بيتعالج على جهاز تاني، أو لسه مخلصش.",
  summary: "الملخص", keyPoints: "أهم النقط", decisions: "القرارات", followUps: "محتاج متابعة", transcript: "النص", speaker: "متكلم", speakers: "المتكلمين", speakerName: "اسم المتكلم ده", whoSaid: "مين قال ده؟", nothingSaid: "مفيش كلام واضح في التسجيل ده.",
  audioDeleted: "الصوت اتمسح", audioKept: "الصوت محفوظ", play: "شغّل", pausePlayer: "وقّف", closePlayer: "اقفل المشغل", cannotPlay: "الصوت ده مش بيشتغل دلوقتي.", edit: "تعديل", save: "حفظ", cancel: "إلغاء", delete: "امسح", deleteSession: "امسح الجلسة", deleteSessionConfirm: "ده هيمسح ملاحظاتها ومهامها وأي صوت محفوظ، ومش هينفع ترجعها.",
  source: "المصدر", send: "ابعت", askPlaceholder: "اسأل عن المساحة دي", askEmpty: "اسأل عن أي حاجة اتقالت هنا", askEmptyInfo: "كل إجابة معاها المكان اللي جت منه.", ask1: "قررنا إيه آخر مرة؟", ask2: "إيه المهام اللي لسه مفتوحة؟", ask3: "لخّص لي آخر محادثة",
  notFound: "ملقتش ده في الكلام اللي اتقال هنا.", thinking: "بدوّر في ذاكرتك", clearChat: "امسح المحادثة", clearChatConfirm: "تمسح المحادثة دي؟",
  open: "مفتوحة", done: "خلصت", addTask: "ضيف مهمة", noTasks: "مفيش مهام مفتوحة", noTasksInfo: "المهام اللي في محادثاتك هتظهر هنا.", due: "ميعادها", overdue: "فات ميعادها", owner: "المسؤول", dueDate: "الميعاد (YYYY-MM-DD)", taskTitle: "المهمة",
  attention: "محتاج انتباهك", suggestionTask: "المهمة دي فات ميعادها", suggestionDecision: "اتقرر، ومفيش مهمة بعده", dismiss: "تجاهل", makeTask: "خليها مهمة",
  instinct: "Instinct", instinctInfo: "نص تاني بيوصل بالإيميل، وغالبًا أدق. الملاحظات العادية بتظهر الأول، ولما الرد يوصل نصه بياخد مكان نصنا.",
  instinctAgree: "موافق إن كل تسجيل جديد يتبعت من Gmail بتاعي للعنوان اللي أختاره", instinctWarn: "لازم الناس اللي في التسجيل يوافقوا على ده كمان. MEMORA AI مش بيقدر يمسح النسخ اللي في Gmail أو عند Instinct.",
  instinctOn: "شغّل", instinctOff: "اقفل", instinctNew: "اعمل مفتاح جديد", instinctKey: "المفتاح بتاعك، بيظهر دلوقتي بس", instinctKeyInfo: "حطه في سكربت Gmail. أي حد معاه المفتاح يقدر يسمع التسجيلات اللي مستنية تتبعت.",
  instinctSeen: "آخر اتصال من Gmail", instinctNever: "Gmail لسه متوصلش. التسجيلات مش هتتبعت لحد ما يتوصل.", instinctQuiet: "Gmail متصلش من فترة، فالتسجيلات الجديدة مش بتتبعت.", instinctRecord: "التسجيل ده هيتبعت كمان بالإيميل لـ Instinct.",
  instinctWaiting: "مستني نص أدق من Instinct", instinctDone: "النص متحسّن من Instinct",
  aiAccess: "وصول الذكاء الاصطناعي", aiAccessInfo: "وصّل مساعد زي Claude. بيقرأ بس، ومن المساحات اللي تختارها بس.", aiAddress: "عنوان الربط", copy: "نسخ", copied: "اتنسخ", aiHow: "في Claude افتح Settings، وبعدها Connectors، وضيف custom connector والصق العنوان ده.",
  connected: "المساعدين المتوصلين", noneConnected: "مفيش مساعد متوصل.", disconnect: "وقّف الوصول", recentReads: "قرأوا إيه", noReads: "لسه محدش قرأ حاجة.",
  language: "اللغة", languageRestart: "التطبيق هيفتح من جديد لتغيير اللغة.", usage: "استخدام النهارده", audioMinutes: "دقايق الصوت", questions: "الأسئلة", support: "تواصل معانا", account: "الحساب",
  deleteAccount: "امسح الحساب", deleteAccountConfirm: "ده هيمسح حسابك وكل الملاحظات وأي صوت باقي، ومش هينفع ترجعهم. اكتب DELETE عشان تكمل.", notConfigured: "النسخة دي لسه مش متوصلة بسيرفر.",
  loading: "بيحمّل", back: "رجوع", ok: "تمام",
  e_offline: "مفيش إنترنت.", e_quota_reached: "الحد المجاني بتاع النهارده خلص. بيبدأ من جديد الساعة 2 الصبح بتوقيت القاهرة.", e_ai_unavailable: "خدمة الذكاء الاصطناعي مش متاحة دلوقتي. جرّب بعد كام دقيقة.",
  e_unreadable_audio: "الملف ده مش بيتقري. جرّب M4A أو MP3 أو WAV.", e_audio_missing: "ملف التسجيل مش موجود.", e_upload_failed: "الرفع محصلش.", e_consent_required: "وافق على المعالجة الأول.",
  e_invalid_credentials: "الإيميل أو كلمة السر مش صح.", e_email_not_confirmed: "افتح الرابط اللي بعتناه على إيميلك الأول.", e_user_already_exists: "الإيميل ده له حساب.", e_weak_password: "اختار كلمة سر أقوى.",
  e_over_email_send_rate_limit: "اتبعت إيميلات كتير. جرّب بعد ساعة.", e_internal: "محصلش. جرّب تاني.",
};

export type Lang = "ar" | "en";
let lang: Lang = (localStorage.getItem("lang") as Lang | null) ?? (getLocales()[0]?.languageCode === "ar" ? "ar" : "en");
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const applyWeb = () => { if (Platform.OS === "web" && typeof document !== "undefined") { document.documentElement.dir = lang === "ar" ? "rtl" : "ltr"; document.documentElement.lang = lang; } };
applyWeb();

export async function setLang(next: Lang) {
  if (next === lang) return;
  lang = next;
  localStorage.setItem("lang", next);
  applyWeb();
  listeners.forEach((f) => f());
  if (Platform.OS !== "web") await matchDirection();
}
/** The phone lays out right to left only after a restart, so this restarts the app when the two differ. */
export async function matchDirection() {
  const rtl = lang === "ar";
  if (Platform.OS === "web" || I18nManager.isRTL === rtl) return;
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
  await reloadAppAsync("language");
}

export function useT() {
  const l = useSyncExternalStore(subscribe, () => lang, () => lang);
  return { lang: l, rtl: l === "ar", t: (k: Key) => (l === "ar" ? ar : en)[k], tError: (code: string) => (l === "ar" ? ar : en)[`e_${code}` as Key] ?? (l === "ar" ? ar : en).e_internal };
}

const locale = (l: Lang) => (l === "ar" ? "ar-EG-u-nu-latn" : "en-GB");
export const formatDate = (iso: string, l: Lang) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(locale(l), { day: "numeric", month: "short", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
export const formatTime = (iso: string, l: Lang) => new Date(iso).toLocaleTimeString(locale(l), { hour: "numeric", minute: "2-digit" });
export const clock = (ms: number) => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, "0"); return `${h ? `${h}:` : ""}${h ? two(Math.floor(s / 60) % 60) : Math.floor(s / 60)}:${two(s % 60)}`; };
/** Joins short facts, keeping an English name and an Arabic date from changing places. */
export const facts = (...parts: (string | number | null | undefined | false)[]) => parts.filter((p) => p || p === 0).map((p) => `\u2068${p}\u2069`).join("  ·  ");
/** Today's date where the user is, as YYYY-MM-DD. */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
