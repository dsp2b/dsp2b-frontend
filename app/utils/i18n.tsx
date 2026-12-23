import { useContext } from "react";
import { UserContext } from "~/context-manager";
import i18n from "~/i18n";

export function useLocale(): string {
  const { locale } = useContext(UserContext);
  return locale || i18n.fallbackLng;
}

export const lngMap: {
  [key: string]: {
    [key: string]: { name: string; value: string; hide?: boolean };
  };
} = {
  en: { en: { name: "English", value: "en" } },
  zh: {
    "zh-CN": { name: "简体中文", value: "zh-CN" },
  },
  ach: {
    "ach-UG": { name: "伪语言", value: "ach-UG", hide: true },
  },
};

// 根据路径获取语言
export function getLocale(request: Request) {
  return getLocaleByURL(request.url) || i18n.fallbackLng;
}

export function getLocaleByURL(url: string) {
  let split = new URL(url).pathname.split("/");
  if (split.length < 1) {
    return "en";
  }
  // 站内跳转时浏览器请求的是 /zh-CN.data，去掉后缀才能认出语言
  let locale = split[1].replace(/\.data$/, "");
  split = locale.split("-");
  let lng = split[0];
  if (split.length === 1) {
    if (lngMap[lng] && lngMap[lng][locale]) {
      return lngMap[lng][locale].value;
    }
  } else if (split.length === 2) {
    locale = split[0] + "-" + split[1].toUpperCase();
    if (lngMap[lng] && lngMap[lng][locale]) {
      return lngMap[lng][locale].value;
    }
  }
  return "";
}

export function getLocaleName(locale: string) {
  let split = locale.split("-");
  let lng = split[0];
  if (split.length === 1) {
    if (lngMap[lng] && lngMap[lng][locale]) {
      return lngMap[lng][locale].name;
    }
  } else if (split.length === 2) {
    if (lngMap[lng] && lngMap[lng][locale]) {
      return lngMap[lng][locale].name;
    }
  }
  return "";
}
