// app/services/session.server.ts
import { createCookieSessionStorage } from "react-router";
import { SESSION_MAX_AGE } from "../utils/session-policy.ts";

// export the whole sessionStorage object
// name 和 secrets 不能改，否则已登录用户的 cookie 会全部失效
export let sessionStorage = createCookieSessionStorage({
  cookie: {
    name: "_session", // use any name you want here
    maxAge: SESSION_MAX_AGE,
    sameSite: "lax", // this helps with CSRF
    path: "/", // remember to add this so the cookie will work in all routes
    httpOnly: true, // for security reasons, make this cookie http only
    secrets: [process.env.SESSION_SECRET || ""], // replace this with an actual secret
    secure: process.env.NODE_ENV === "production", // enable this in prod only
  },
});

// you can also export the methods individually for your own usage
export let { getSession, commitSession, destroySession } = sessionStorage;
