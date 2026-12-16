process.env.NODE_ENV = process.env.NODE_ENV ?? "production";

const [
  { default: compression },
  { default: express },
  { createRequestHandler },
  build,
] = await Promise.all([
  import("compression"),
  import("express"),
  import("@react-router/express"),
  import("./build/server/index.js"),
]);

const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const HOST = process.env.HOST;

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(compression());

app.use(
  "/assets",
  express.static("build/client/assets", { immutable: true, maxAge: "1y" })
);
app.use(express.static("build/client", { maxAge: "1h" }));

app.all(
  "/{*splat}",
  createRequestHandler({
    build,
    mode: process.env.NODE_ENV,
  })
);

const onListen = () => {
  console.log(`[server] listening on http://${HOST || "localhost"}:${PORT}`);
};

if (HOST) {
  app.listen(PORT, HOST, onListen);
} else {
  app.listen(PORT, onListen);
}
