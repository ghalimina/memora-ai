import { test } from "node:test";
import assert from "node:assert/strict";
import { betterWords } from "./better-words.ts";

test("a clearer hearing of the same sentence is taken", () => {
  for (const [first, second] of [
    ["كريمها يصلح صفحة الدفع قبل يوم التلات الجي", "كريم هيصلح صفحة الدفع قبل يوم الثلاثاء الجاي"],
    ["وسلم هي اللي هتبعط عرض السعر للعميل بق", "وسلمى هي اللي هتبعت عرض السعر للعميل بكرة"],
    ["والميزانية خمسين ألف بني", "والميزانية خمسين ألف جنيه"],
    ["والميزانية خمسين ألف جنيه", "والميزانية 50000 جنيه"],
  ]) assert.equal(betterWords(first, second), second);
});

test("anything else keeps what was there", () => {
  assert.equal(betterWords("التصميم خلص", null), null);
  assert.equal(betterWords("التصميم خلص", "  "), null);
  assert.equal(betterWords("التصميم خلص", "التصميم خلص"), null);
  assert.equal(betterWords("قررنا إن الإطلاق يوم الأحد", "هات الشاي يا محمد لو سمحت"), null, "it heard the room");
  assert.equal(betterWords("خلينا نخلص موضوع إطلاق الموقع الجديد النهارده", "خلينا نخلص"), null, "it stopped half-way");
  assert.equal(betterWords("لسه ما قررناش حاجة في الإعلانات", "لسه هو مقرر نشر حاجه في الاعلانات"), null, "the meaning turned around");
  assert.equal(betterWords("والميزانية 50 ألف جنيه", "والميزانية 15 ألف جنيه"), null, "another number");
  assert.equal(betterWords("ومش هنزود عليها", "ومشاه زود عليها"), null);
  assert.equal(betterWords("الـ design review يوم الاثنين", "الديزاين ريفيو يوم الاثنين"), null, "English stays in English");
});
