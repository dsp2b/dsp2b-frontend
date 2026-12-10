import test from "node:test";
import assert from "node:assert/strict";
import i18nextServer, {
  detectLocaleFromHeader,
  langCookie,
} from "../i18next.server.ts";

test("detectLocaleFromHeader 按权重匹配支持的语言", () => {
  assert.equal(detectLocaleFromHeader("zh-CN,zh;q=0.9,en;q=0.8"), "zh-CN");
  assert.equal(detectLocaleFromHeader("zh-TW;q=0.9,en;q=0.8"), "zh-CN");
  assert.equal(detectLocaleFromHeader("en-US,en;q=0.9,zh-CN;q=0.8"), "en");
  assert.equal(detectLocaleFromHeader("fr-FR,fr;q=0.9"), null);
  assert.equal(detectLocaleFromHeader(null), null);
});

test("i18nextServer.getLocale 优先使用 cookie，再回退 Accept-Language 与默认语言", async () => {
  const cookieHeader = (await langCookie.serialize("zh-CN")).split(";")[0];
  const reqWithCookie = new Request("https://www.dsp2b.com/", {
    headers: {
      Cookie: cookieHeader,
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
  assert.equal(await i18nextServer.getLocale(reqWithCookie), "zh-CN");

  const reqWithHeader = new Request("https://www.dsp2b.com/", {
    headers: { "Accept-Language": "zh-CN,zh;q=0.9" },
  });
  assert.equal(await i18nextServer.getLocale(reqWithHeader), "zh-CN");

  const reqFallback = new Request("https://www.dsp2b.com/");
  assert.equal(await i18nextServer.getLocale(reqFallback), "en");
});
