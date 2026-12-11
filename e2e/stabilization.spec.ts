import { test, expect, type Page } from "@playwright/test";
import { person } from "../tests/helpers";
import { exportCharacter } from "../src/storage";
import { setCreationStage } from "../src/engine/character";
async function load(page: Page, stage: "review" | "education") {
  const c=person(); setCreationStage(c,stage); c.money.gold=100; c.generation.capitalRoll=[6,6];
  await page.goto("./");
  await page.getByLabel("Импорт JSON",{exact:true}).setInputFiles({name:"control.json",mimeType:"application/json",buffer:Buffer.from(exportCharacter(c))});
}
test("VIII-R07 завершение создания начинает лист сверху",async({page})=>{
  await load(page,"review");
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  expect(await page.evaluate(()=>window.scrollY)).toBeGreaterThan(100);
  // DOM click avoids Playwright scrolling to the button and masking the regression.
  await page.getByRole("button",{name:"Завершить создание персонажа",exact:true}).evaluate((b:HTMLButtonElement)=>b.click());
  await expect(page.getByRole("button",{name:"Имущество",exact:true})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
});
test("VIII-R07 образование → магазин сверху; покупка сохраняет прокрутку",async({page})=>{
  await load(page,"education");
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  expect(await page.evaluate(()=>window.scrollY)).toBeGreaterThan(100);
  await page.getByRole("button",{name:/Далее: Снаряжение/}).evaluate((b:HTMLButtonElement)=>b.click());
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
  const buy=page.getByRole("button",{name:"Купить Кинжал",exact:true});
  await buy.scrollIntoViewIfNeeded();
  const y=await page.evaluate(()=>window.scrollY); expect(y).toBeGreaterThan(0);
  await buy.evaluate((b:HTMLButtonElement)=>b.click());
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(y);
});
