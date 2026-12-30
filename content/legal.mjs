// Privacy policy and terms, shown both in the app and on the website. Raise the version after any real change:
// the app then asks for consent again.
export const POLICY_VERSION = "2026-12-30.4";

export const legal = {
  en: {
    privacy: { title: "Privacy policy", intro: "MEMORA AI turns conversations you choose to record into notes you can search. This page says what happens to your data.", sections: [
      ["What we collect", ["Your email and display name.", "Audio you record or upload, until it is turned into text.", "Transcripts, summaries, decisions, tasks and your questions.", "Your consent choices, daily usage counts, and a log of what connected AI assistants read.", "We do not collect your location or contacts, and there are no ads or trackers."]],
      ["Your audio", ["Audio is deleted from our storage and from the app after transcription, unless you turn on “Keep audio” for that session.", "Each session shows when its audio was deleted. If transcription fails, the audio is kept so nothing is lost, and you can delete it at any time.", "To tell speakers apart, your phone compares the voices in the recording. This happens on the phone. Only a speaker number for each sentence is saved, and nothing that describes a voice."]],
      ["Who processes your data", ["Supabase stores your account and notes, and holds audio until it is deleted.", "Cloudflare Workers AI or Groq turns audio into text, writes notes and answers questions. If one is not available, the other does the work.", "Cloudflare says it does not train AI models on this content. Groq's Zero Data Retention setting is on for our account.", "If both are unavailable, a computer run by our team may process the request. It does not save audio or text.", "We do not sell your data, and we do not use it to train AI."]],
      ["AI assistants you connect", ["You can connect an assistant such as Claude. It can only read, and only the workspaces you pick.", "What it reads is then handled under that assistant's own privacy policy.", "You can see each access and stop it at any time under AI access."]],
      ["Second transcript by email (Instinct)", ["This is off until you turn it on in Settings. When it is on, each new recording is sent from your own Gmail to the address you chose, and the text that comes back replaces ours.", "The audio stays in our storage until it is sent, and is then deleted. If it is not sent within 6 hours, it is deleted the next time you open the app.", "The copies in Gmail and with that assistant follow their own privacy policies, and we cannot delete them. Everyone in the recording must agree to this."]],
      ["Recording other people", ["Tell everyone and get their agreement before you record. In many places the law requires it."]],
      ["Your control", ["Read, correct or delete any session in the app.", "Delete your account in Settings. This removes your notes, tasks, questions and any remaining audio from our systems. Provider backups expire on the provider's own schedule."]],
      ["Security", ["Data is encrypted in transit. Every read is checked in the database, so each user reaches only their own workspaces."]],
      ["Children", ["MEMORA AI is not for people under 16."]],
      ["Contact", ["Questions or requests: {email}"]],
    ] },
    terms: { title: "Terms of use", intro: "By using MEMORA AI you agree to these terms.", sections: [
      ["Using the app", ["You must be 16 or older and keep your password safe.", "You are responsible for what you record, and for getting the agreement of everyone in the conversation.", "Do not use the app to record people secretly, break the law or harm anyone."]],
      ["Your content", ["Your recordings and notes stay yours. You let us process them only to provide the app."]],
      ["AI results", ["Transcripts, notes and answers are made by AI and can be wrong. Open the source sentence before you rely on one.", "The app is not legal, medical or financial advice."]],
      ["Limits", ["Audio and questions have daily limits. When you reach one, your recording is kept and can be processed later.", "The service is provided as it is, and may change or stop."]],
      ["Ending", ["You can delete your account at any time. We may close accounts that break these terms."]],
      ["Contact", ["{email}"]],
    ] },
  },
  ar: {
    privacy: { title: "سياسة الخصوصية", intro: "تطبيق MEMORA AI بيحوّل المحادثات اللي بتختار تسجلها لملاحظات تقدر تبحث فيها. الصفحة دي بتوضح إيه اللي بيحصل لبياناتك.", sections: [
      ["البيانات اللي بنجمعها", ["إيميلك والاسم اللي بتكتبه.", "الصوت اللي بتسجله أو ترفعه، لحد ما يتحول لنص.", "النصوص والملخصات والقرارات والمهام وأسئلتك.", "موافقاتك، وعدد استخداماتك اليومية، وسجل باللي قرأه أي مساعد ذكي وصلته.", "مش بنجمع موقعك ولا جهات اتصالك، ومفيش إعلانات ولا أدوات تتبع."]],
      ["الصوت", ["الصوت بيتمسح من التخزين ومن التطبيق بعد تحويله لنص، إلا لو شغّلت «الاحتفاظ بالصوت» للجلسة دي.", "كل جلسة بيظهر فيها وقت مسح الصوت. لو التحويل فشل، الصوت بيفضل محفوظ عشان ميضيعش، وتقدر تمسحه في أي وقت.", "عشان نفرّق بين المتكلمين، موبايلك بيقارن الأصوات اللي في التسجيل. ده بيحصل على الموبايل نفسه، وبنحفظ رقم المتكلم لكل جملة بس، ومش بنحفظ أي حاجة بتوصف صوت حد."]],
      ["مين بيعالج بياناتك", ["Supabase بيخزن حسابك وملاحظاتك، والصوت لحد ما يتمسح.", "Cloudflare Workers AI أو Groq بيحول الصوت لنص ويكتب الملاحظات ويرد على الأسئلة. لو واحد مش متاح، التاني بيعمل الشغل.", "Cloudflare بتقول إنها مش بتدرب نماذج ذكاء اصطناعي على المحتوى ده. وخاصية عدم الاحتفاظ بالبيانات عند Groq مفعّلة في حسابنا.", "لو الاتنين مش متاحين، ممكن جهاز تابع لفريقنا يعالج الطلب، ومش بيحفظ صوت ولا نص.", "مش بنبيع بياناتك، ومش بنستخدمها في تدريب الذكاء الاصطناعي."]],
      ["المساعدين اللي بتوصلهم", ["تقدر توصل مساعد زي Claude. بيقرأ بس، ومن المساحات اللي إنت اخترتها بس.", "اللي بيقرأه بعد كده بيخضع لسياسة خصوصية المساعد نفسه.", "تقدر تشوف كل مرة قرأ فيها وتوقفه في أي وقت من «وصول الذكاء الاصطناعي»."]],
      ["نص تاني بالإيميل (Instinct)", ["مقفول لحد ما تشغّله بنفسك من الإعدادات. لما يشتغل، كل تسجيل جديد بيتبعت من Gmail بتاعك للعنوان اللي إنت كاتبه، والنص اللي بيرجع بياخد مكان نصنا.", "الصوت بيفضل في التخزين بتاعنا لحد ما يتبعت، وبعدها بيتمسح. لو متبعتش خلال 6 ساعات، بيتمسح أول ما تفتح التطبيق.", "النسخ اللي في Gmail وعند المساعد بتمشي على سياسة الخصوصية بتاعتهم، ومنقدرش نمسحها. لازم كل الموجودين في التسجيل يوافقوا على ده."]],
      ["تسجيل ناس تانية", ["بلّغ كل الموجودين وخد موافقتهم قبل التسجيل. القانون بيشترط ده في أماكن كتير."]],
      ["التحكم في بياناتك", ["تقدر تقرأ أو تصلح أو تمسح أي جلسة من التطبيق.", "تقدر تمسح حسابك من الإعدادات، وده بيمسح ملاحظاتك ومهامك وأسئلتك وأي صوت باقي من أنظمتنا. النسخ الاحتياطية عند مزودي الخدمة بتنتهي حسب مواعيدهم."]],
      ["الأمان", ["البيانات مشفرة أثناء النقل. وكل قراءة بتتراجع في قاعدة البيانات، فكل مستخدم بيوصل لمساحاته بس."]],
      ["الأطفال", ["التطبيق مش مخصص لمن هم أقل من 16 سنة."]],
      ["التواصل", ["للأسئلة أو الطلبات: {email}"]],
    ] },
    terms: { title: "شروط الاستخدام", intro: "باستخدامك MEMORA AI إنت موافق على الشروط دي.", sections: [
      ["استخدام التطبيق", ["لازم يكون عمرك 16 سنة أو أكتر، وتحافظ على كلمة السر.", "إنت مسؤول عن اللي بتسجله، وعن أخد موافقة كل الموجودين في المحادثة.", "ممنوع تستخدم التطبيق في تسجيل الناس من غير علمهم أو مخالفة القانون أو إيذاء أي حد."]],
      ["المحتوى بتاعك", ["تسجيلاتك وملاحظاتك ملكك. وإنت بتسمح لنا نعالجها عشان نقدم الخدمة بس."]],
      ["نتائج الذكاء الاصطناعي", ["النصوص والملاحظات والإجابات بيعملها ذكاء اصطناعي وممكن تكون غلط. افتح الجملة الأصلية قبل ما تعتمد عليها.", "التطبيق مش استشارة قانونية أو طبية أو مالية."]],
      ["الحدود", ["فيه حد يومي للصوت والأسئلة. لما توصله، تسجيلك بيفضل محفوظ ويتعالج بعدين.", "الخدمة مقدمة كما هي، وممكن تتغير أو تتوقف."]],
      ["إنهاء الاستخدام", ["تقدر تمسح حسابك في أي وقت. وممكن نقفل الحسابات اللي بتخالف الشروط."]],
      ["التواصل", ["{email}"]],
    ] },
  },
};
