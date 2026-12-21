import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/_index.tsx"),
  route("health", "routes/health.tsx"),
  route("upload", "routes/upload.tsx"),
  route("web-api/blueprint", "routes/web-api.blueprint.ts"),
  route("web-api/blueprint/:id", "routes/web-api.blueprint.$id.ts"),
  route("web-api/collection/:id", "routes/web-api.collection.$id.ts"),
  route("web-api/user/edit", "routes/web-api.user.edit.ts"),
  route("dsp2b/*", "routes/dsp2b.$.tsx"),
  route("open-api/blueprint/:id", "routes/open-api.blueprint.$id.ts"),
  route("login/logout", "routes/login/logout.tsx"),
  route("login/oauth", "routes/login/oauth.tsx"),
  route("login/qq/callback", "routes/login/qq.callback.tsx"),
  route("login/discord/callback", "routes/login/discord.callback.tsx"),
  route(":lng", "routes/$lng.tsx", [
    index("routes/$lng._index.tsx"),
    route("blueprint/:id", "routes/$lng.blueprint.$id.tsx"),
    route("collection", "routes/$lng.collection.tsx"),
    route("collection/:id", "routes/$lng.collection_.$id.tsx"),
    route("create/blueprint/:id?", "routes/$lng.create.blueprint.$(id).tsx"),
    route("create/collection/:id?", "routes/$lng.create.collection.$(id).tsx"),
    route("login", "routes/$lng.login.tsx"),
    route("register", "routes/$lng.register.tsx"),
    route("tools", "routes/$lng.tools.tsx"),
    route("ui", "routes/ui.tsx"),
    route("user/edit", "routes/$lng.user.edit.tsx"),
    route("user/:uid?", "routes/$lng.user.($uid).tsx", [
      index("routes/$lng.user.($uid)._index.tsx"),
      route("collection", "routes/$lng.user.($uid).collection.tsx"),
    ]),
  ]),
] satisfies RouteConfig;
