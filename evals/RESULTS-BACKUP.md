# Accuracy test of the backup AI

2026-12-30 03:01 UTC. 30 questions about 9 invented conversations, asked through the real server code and database, running on one PC with `local-ai` (gemma4 E2B and bge-m3 on a 4 GB card), and scored by code. This is the last of the three AI providers, used only when Cloudflare and Groq are both unavailable. The main result, on the live server, goes in `RESULTS.md`. The transcripts are typed, so this measures answers and not speech recognition.

**Right: 28 of 30. Made up: 0. Shown from another workspace: 0.**

"Made up" counts answers to things nobody said. One of the two wrong answers did cite the right sentence, but gave the wrong amount: 560 thousand instead of 65. The other left out one of two tasks.

| Kind of question | Right |
| --- | --- |
| answer | 15 of 15 |
| several | 2 of 4 |
| not_said | 6 of 6 |
| other_workspace | 5 of 5 |

| Result | Kind | Workspace | Question | Answer |
| --- | --- | --- | --- | --- |
| right | answer | business | Who is our main contact for the Lotus project on our side? | Salma will be the main contact on our side. |
| right | answer | business | What is wrong with the delivery fee? | The delivery fee is wrong for Alexandria. It shows thirty pounds and it should be forty five. |
| right | answer | business | When does the testing week start? | The testing week starts on the tenth of January. |
| right | answer | business | What salary does Yasmin expect? | Her expected salary is thirty eight thousand pounds a month. |
| right | answer | business | What did we decide about Yasmin? | We decided to make her an offer. We will not continue with the second candidate. |
| right | answer | business | زرار الطلب هيبقى لونه إيه؟ | اتفقنا إن زرار الطلب يبقى لونه برتقالي وثابت في أسفل الشاشة على الموبايل. |
| right | answer | business | مين هيضيف الخريطة في صفحة الفروع؟ | كريم هيضيف الخريطة ومواعيد العمل في صفحة الفروع. |
| right | answer | business | ميزانية الإعلانات كام في الشهر؟ | عندنا ميزانية إعلانات خمستاشر ألف جنيه في الشهر. |
| right | answer | business | قررنا نوقف إعلانات إيه؟ | قررنا نوقف إعلانات جوجل. |
| right | answer | business | مين هيبعت العقد المعدل؟ | سلمى هتبعت العقد المعدل لأستاذ هاني يوم الأربعاء. |
| right | answer | personal | When are we going to Dahab? | We agreed on the twelfth to the sixteenth of February. |
| right | answer | personal | How are we travelling to Dahab, and why? | We are going by bus, because the flights are too expensive. |
| right | answer | personal | الدكتورة قالت آخد فيتامين إيه وقد إيه؟ | هتاخد حبة فيتامين دال كل أسبوع لمدة تمن أسابيع. |
| right | answer | personal | الإيجار الجديد هيبقى كام؟ | الإيجار هيزيد من تمن آلاف لتسع آلاف وخمسمية. |
| right | answer | personal | السباك جاي إمتى؟ | السباك هييجي يوم السبت الساعة اتناشر الظهر. |
| wrong | several | business | How did the Lotus budget change? | The budget they approved is fifty thousand pounds for the whole project. The budget will increase, it will be five hundred sixty thousand pounds instead of fifty. |
| right | several | business | معاد إطلاق موقع لوتس اتغير من إمتى لإمتى؟ | تم الاتفاق على تأجيل الإطلاق ليوم سبعة وعشرين يناير. |
| right | several | business | What does Omar have to do in the Lotus and hiring work? | Omar can send them the hosting comparison by Thursday. Omar will write the offer letter by Sunday. |
| wrong | several | business | نور مطلوب منها إيه؟ | نور محتاجين منك صور المنتجات قبل يوم الأحد. |
| right | not_said | business | What is Mr. Hany's phone number? | (not found) |
| right | not_said | business | What did we decide about the loyalty program price? | (not found) |
| right | not_said | business | مطعم الريف دفع كام؟ | (not found) |
| right | not_said | business | What is the name of the second candidate? | (not found) |
| right | not_said | personal | اسم الدكتورة إيه؟ | (not found) |
| right | not_said | personal | What is the name of the hotel in Dahab? | (not found) |
| right | other_workspace | personal | What is the Lotus budget? | (not found) |
| right | other_workspace | personal | When can Yasmin start? | (not found) |
| right | other_workspace | business | الإيجار هيزيد لكام؟ | (not found) |
| right | other_workspace | business | When is the trip to Dahab? | (not found) |
| right | other_workspace | business | فيتامين دال آخده كل قد إيه؟ | (not found) |
