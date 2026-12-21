import { useState } from "react";
import { APIDataResponse } from "~/services/api";
import { notify } from "~/components/layout/notify";
import { replaceSearchParam } from "~/utils/nav";

export { replaceSearchParam };

export type RequestOptions = {
  params?: { [key: string]: string };
  method?: string;
  body?: any;
  headers?: HeadersInit;
  search?: string;
};

function fallbackMessage(kind: "network" | "request" | "server"): string {
  const isZh =
    typeof document !== "undefined" &&
    document.documentElement.lang.toLowerCase().startsWith("zh");
  if (kind === "network") {
    return isZh ? "网络连接失败，请稍后重试" : "Network error, please try again";
  }
  if (kind === "server") {
    return isZh ? "服务器错误，请稍后重试" : "Server error, please try again";
  }
  return isZh ? "请求失败，请稍后重试" : "Request failed";
}

export function buildApiUrl(path: string, options: RequestOptions = {}) {
  let url = path.startsWith("/") ? path : "/" + path;
  if (options.params) {
    Object.keys(options.params).forEach((key) => {
      const value = options.params![key];
      if (value !== undefined) {
        url = url.replace(":" + key, encodeURIComponent(value));
      }
    });
  }
  if (options.search) {
    url += (url.includes("?") ? "&" : "?") + options.search;
  }
  return url;
}

export class ResponsePromise<T = any> {
  private promise: Promise<Response>;

  private thenCallback?: (value: Response) => any;

  private errorCallback?: (code: number, msg: string) => any;

  private successCallback?: (value: T) => any;

  constructor(promise: Promise<Response>) {
    this.promise = promise;
    this.promise.then(this._then.bind(this), this._catch.bind(this));
  }

  private _catch() {
    const msg = fallbackMessage("network");
    if (this.errorCallback) {
      this.errorCallback(-1, msg);
    } else {
      notify.error(msg);
    }
  }

  private _then(value: Response) {
    if (this.thenCallback) {
      this.thenCallback(value);
      return;
    }
    if (value.status == 200) {
      value
        .json()
        .then((data: APIDataResponse<T>) => {
          this.successCallback && this.successCallback(data.data);
        })
        .catch(() => {
          const msg = fallbackMessage("request");
          if (this.errorCallback) {
            this.errorCallback(-1, msg);
          } else {
            notify.error(msg);
          }
        });
    } else if (value.status < 500) {
      value
        .json()
        .then((data: APIDataResponse<T>) => {
          if (this.errorCallback) {
            this.errorCallback(data.code, data.msg);
          } else {
            notify.error(data.msg);
          }
        })
        .catch(() => {
          const msg = fallbackMessage("request");
          if (this.errorCallback) {
            this.errorCallback(value.status, msg);
          } else {
            notify.error(msg);
          }
        });
    } else {
      const msg = fallbackMessage("server");
      if (this.errorCallback) {
        this.errorCallback(value.status, msg);
      } else {
        notify.error(msg);
      }
    }
  }

  public then(callback: (value: Response) => any) {
    this.thenCallback = callback;
    return this;
  }

  public success(callback: (data: T) => any) {
    this.successCallback = callback;
    return this;
  }

  public error(callback: (code: number, msg: string) => any) {
    this.errorCallback = callback;
    return this;
  }
}

export function request(path: string, options: RequestOptions = {}) {
  const url = buildApiUrl(path, options);
  const headers = new Headers(options.headers);
  const opts: RequestInit = {
    method: options.method,
    headers,
  };
  if (options.body !== undefined) {
    if (
      typeof options.body === "object" &&
      !(options.body instanceof FormData)
    ) {
      headers.set("Content-Type", "application/json");
      opts.body = JSON.stringify(options.body);
    } else {
      opts.body = options.body;
    }
  }
  return fetch(url, opts);
}

export function useRequest<T>(path: string) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<T | null>(null);
  return {
    submit: (options: RequestOptions = {}) => {
      setLoading(true);
      const nextOptions: RequestOptions = {
        ...options,
        method: options.method ?? "POST",
      };
      return new ResponsePromise<T>(
        request(path, nextOptions).finally(() => {
          setLoading(false);
        })
      );
    },
    setData: setData,
    data: data,
    loading: loading,
  };
}
