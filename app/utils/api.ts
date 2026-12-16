import { message } from "antd";
import { useState } from "react";
import { APIDataResponse } from "~/services/api";

export type RequestOptions = {
  params?: { [key: string]: string };
  method?: string;
  body?: any;
  headers?: HeadersInit;
  search?: string;
};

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
    this.promise.then(this._then.bind(this));
  }

  private _then(value: Response) {
    if (this.thenCallback) {
      this.thenCallback(value);
      return;
    }
    if (value.status == 200) {
      value.json().then((data: APIDataResponse<T>) => {
        this.successCallback && this.successCallback(data.data);
      });
    } else if (value.status < 500) {
      value
        .json()
        .then((data: APIDataResponse<T>) => {
          if (this.errorCallback) {
            this.errorCallback(data.code, data.msg);
          } else {
            message.error(data.msg);
          }
        })
        .catch(() => {
          message.error("Request failed");
        });
    } else {
      message.error("Server error");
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

export function replaceSearchParam(
  search: string,
  params: { [key: string]: any }
): string {
  for (const key in params) {
    if (search.indexOf(key + "=") > -1) {
      const regex = new RegExp(key + "=.*?(&|$)");
      search = search.replace(regex, key + "=" + params[key] + "$1");
    } else {
      search += (search ? "&" : "") + key + "=" + params[key];
    }
  }
  return search;
}
