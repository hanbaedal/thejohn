require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

console.log("[thejohn] boot", {
    node: process.version,
    cwd: process.cwd(),
    port: process.env.PORT || "(default 3000)"
});

const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");
const {
    connectDb,
    getDb,
    isDbReady,
    getLastDbError,
    hasMongoConfig,
    buildUriFromParts
} = require("./db");

const authRoutes = require("./routes/auth");
const staffRoutes = require("./routes/staff");
const productRoutes = require("./routes/products");
const vendorRoutes = require("./routes/vendors");
const vendorProspectRoutes = require("./routes/vendorProspects");
const vendorNewRoutes = require("./routes/vendorNew");
const orderRoutes = require("./routes/orders");
const vendorEmailRoutes = require("./routes/vendorEmail");
const supervisorRoutes = require("./routes/supervisor");
const accessRoutes = require("./routes/access");
const supportNewsRoutes = require("./routes/supportNews");
const supportBoardRoutes = require("./routes/supportBoard");
const supportInquiryRoutes = require("./routes/supportInquiry");
const { requireRole } = require("./middleware/auth");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

/**
 * apex → www 리다이렉트는 CANONICAL_HOST=www 일 때만 (Render 환경 변수).
 * Cloudflare에서 www → apex 규칙이 있으면 서버까지 www로 보내면 ERR_TOO_MANY_REDIRECTS 루프.
 */
app.use(function (req, res, next) {
    if (String(process.env.CANONICAL_HOST || "").trim().toLowerCase() !== "www") {
        return next();
    }
    const host = String(req.headers.host || "")
        .split(":")[0]
        .toLowerCase();
    if (host === "thejohn.co.kr") {
        return res.redirect(301, "https://www.thejohn.co.kr" + req.originalUrl);
    }
    next();
});

function resolveStaticRoot() {
    var pub = path.join(__dirname, "public");
    if (fs.existsSync(path.join(pub, "index.html"))) return pub;
    var parent = path.join(__dirname, "..");
    if (fs.existsSync(path.join(parent, "index.html"))) return parent;
    console.warn("[thejohn] index.html not found — check build (npm run build)");
    return pub;
}

const staticRoot = resolveStaticRoot();
console.log("[thejohn] static root:", staticRoot);

function parseOrigins() {
    const raw = process.env.ALLOWED_ORIGINS || "";
    const list = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    if (list.length) return list;
    return true;
}

function dbErrorHint(msg) {
    var m = String(msg || "");
    if (/설정 없음|NO_CONFIG/i.test(m)) {
        return "Render Environment에 MONGODB_USER, MONGODB_PASSWORD, MONGODB_HOST(또는 MONGODB_URI)를 설정한 뒤 Manual Deploy 하세요.";
    }
    if (/bad auth|Authentication failed/i.test(m)) {
        return "Atlas 비밀번호와 Render MONGODB_PASSWORD가 일치하는지 확인하세요.";
    }
    if (/SSL|TLS|tlsv1|alert internal/i.test(m)) {
        return "Atlas Network Access에 0.0.0.0/0을 추가하고, MONGODB_USER/PASSWORD/HOST 분리 설정을 권장합니다.";
    }
    if (/ENOTFOUND|getaddrinfo/i.test(m)) {
        return "MONGODB_HOST(클러스터 주소)가 올바른지 확인하세요.";
    }
    return "잠시 후 다시 시도하거나 /api/health 의 dbError를 확인하세요.";
}

function requireDb(req, res, next) {
    if (isDbReady()) return next();

    if (!hasMongoConfig()) {
        return res.status(503).json({
            ok: false,
            code: "NO_MONGO_CONFIG",
            error: "MongoDB 환경 변수가 없습니다. Render Environment를 확인해 주세요.",
            hint: dbErrorHint("설정 없음")
        });
    }

    var connectTimeoutMs = 25000;
    var timedOut = false;
    var timer = setTimeout(function () {
        timedOut = true;
        return res.status(503).json({
            ok: false,
            code: "DB_CONNECT_TIMEOUT",
            error: "데이터베이스 연결 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.",
            dbError: getLastDbError(),
            hint: dbErrorHint(getLastDbError())
        });
    }, connectTimeoutMs);

    connectDb()
        .then(function () {
            if (timedOut) return;
            clearTimeout(timer);
            next();
        })
        .catch(function () {
            if (timedOut) return;
            clearTimeout(timer);
            var errMsg = getLastDbError();
            return res.status(503).json({
                ok: false,
                code: "DB_UNAVAILABLE",
                error: "데이터베이스에 연결할 수 없습니다. " + dbErrorHint(errMsg),
                dbError: errMsg
            });
        });
}

app.use(
    cors({
        origin: parseOrigins(),
        credentials: true
    })
);
app.use("/api/marketing-materials", express.json({ limit: "70mb" }));
app.use(express.json({ limit: "15mb" }));

/** Render health check — 즉시 200 (DB 상세 조회·마이그레이션과 분리) */
app.get("/api/health", function (req, res) {
    if (!isDbReady() && hasMongoConfig()) {
        connectDb().catch(function () {});
    }
    let imageCdnBase = "";
    try {
        const { imageCdnBaseUrl } = require("./lib/imageR2");
        imageCdnBase = imageCdnBaseUrl();
    } catch (cdnErr) {
        /* R2 미설정 */
    }
    const jwtOk = envTrim("JWT_SECRET").length >= 16;
    res.status(200).json({
        ok: true,
        service: "thejhon-homepage",
        db: isDbReady(),
        dbError: isDbReady() ? "" : getLastDbError(),
        imageCdnBase: imageCdnBase,
        loginReady: jwtOk && isDbReady()
    });
});

app.get("/api/health/detail", async function (req, res) {
    const payload = {
        ok: true,
        service: "thejhon-homepage",
        db: isDbReady(),
        dbError: isDbReady() ? "" : getLastDbError(),
        loginSource: "mongodb collections staff and vendors (not source code)"
    };
    if (isDbReady()) {
        try {
            const { DEFAULT_STAFF_IDS, findExpectedStaffInDb, staffSeedAccountsOk } = require("./lib/staffFields");
            const { getAdminStaffLoginIds } = require("./lib/staffOrderEnabled");
            const docs = await findExpectedStaffInDb(getDb());
            payload.staffInDb = docs;
            payload.staffExpected = DEFAULT_STAFF_IDS;
            payload.staffOk = staffSeedAccountsOk(docs);
            payload.adminStaffLoginIds = await getAdminStaffLoginIds();
            payload.orderEnabledStaffLoginIds = payload.adminStaffLoginIds;
            payload.vendorCount = await getDb().collection("vendors").countDocuments();
        } catch (detailErr) {
            payload.healthDetailError = detailErr.message || String(detailErr);
        }
    }
    res.json(payload);
});

app.get("/api/env-check", (req, res) => {
    res.json({
        ok: true,
        env: {
            MONGODB_URI: !!process.env.MONGODB_URI,
            MONGODB_USER: !!envTrim("MONGODB_USER"),
            MONGODB_PASSWORD: !!envTrim("MONGODB_PASSWORD"),
            MONGODB_HOST: !!envTrim("MONGODB_HOST"),
            mongoFromParts: !!buildUriFromParts(),
            MONGODB_DB: process.env.MONGODB_DB || "thejhon",
            JWT_SECRET: !!(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16),
            THEJHON_SEED_SUPERVISOR_PASSWORD: !!process.env.THEJHON_SEED_SUPERVISOR_PASSWORD,
            NAVER_SEARCH_CLIENT_ID: !!envTrim("NAVER_SEARCH_CLIENT_ID"),
            NAVER_SEARCH_CLIENT_SECRET: !!envTrim("NAVER_SEARCH_CLIENT_SECRET"),
            SMTP_HOST: !!envTrim("SMTP_HOST"),
            SMTP_PORT: !!envTrim("SMTP_PORT"),
            SMTP_USER: !!envTrim("SMTP_USER"),
            SMTP_PASS: !!envTrim("SMTP_PASS"),
            MAIL_FROM: !!envTrim("MAIL_FROM"),
            ALLOWED_ORIGINS: !!process.env.ALLOWED_ORIGINS,
            PORT_set: !!process.env.PORT,
            R2_ACCOUNT_ID: !!envTrim("R2_ACCOUNT_ID"),
            R2_ACCESS_KEY_ID: !!envTrim("R2_ACCESS_KEY_ID"),
            R2_SECRET_ACCESS_KEY: !!envTrim("R2_SECRET_ACCESS_KEY"),
            R2_BUCKET_NAME: envTrim("R2_BUCKET_NAME") || "thejohn",
            R2_PUBLIC_BASE_URL: !!envTrim("R2_PUBLIC_BASE_URL")
        },
        db: isDbReady(),
        dbError: isDbReady() ? "" : getLastDbError()
    });
});

app.post("/api/admin/reconnect-db", requireDb, requireRole("supervisor", "admin"), async function (req, res) {
    try {
        await connectDb();
        const { ensureDefaultStaffSeeds, findExpectedStaffInDb, staffSeedAccountsOk } =
            require("./lib/staffFields");
        await ensureDefaultStaffSeeds(getDb());
        const staffInDb = await findExpectedStaffInDb(getDb());
        const staffOk = staffSeedAccountsOk(staffInDb);
        res.json({
            ok: true,
            db: true,
            staffOk,
            staffInDb
        });
    } catch (err) {
        res.status(503).json({ ok: false, db: false, error: err.message });
    }
});

app.use("/api/auth", requireDb, authRoutes);
app.use("/api/staff", requireDb, staffRoutes);
app.use("/api/products", requireDb, productRoutes);
app.use("/api/vendors", requireDb, vendorRoutes);
app.use("/api/vendor-prospects", requireDb, vendorProspectRoutes);
app.use("/api/vendor-new", requireDb, vendorNewRoutes);
app.use("/api/orders", requireDb, orderRoutes);
app.use("/api/transaction-manual", requireDb, require("./routes/transactionManual"));
app.use("/api/sales-reports", requireDb, require("./routes/salesReports"));
app.use("/api/tax-invoices", requireDb, require("./routes/taxInvoices"));
app.use("/api/sales-ledgers", requireDb, require("./routes/salesLedgers"));
app.use("/api/vendor-email", requireDb, vendorEmailRoutes);
app.use("/api/supervisor", requireDb, supervisorRoutes);
app.use("/api/access", requireDb, accessRoutes);
app.use("/api/support-news", requireDb, supportNewsRoutes);
app.use("/api/support-board", requireDb, supportBoardRoutes);
app.use("/api/support-inquiry", requireDb, supportInquiryRoutes);
app.use("/api/marketing-materials", requireDb, require("./routes/marketingMaterials"));

function setNoCacheGateHeaders(res, filePath) {
    var base = path.basename(String(filePath || "")).toLowerCase();
    if (
        base === "index.html" ||
        base === "public-site-config.js" ||
        base === "auth-storage.js" ||
        base === "auth.js" ||
        base === "thejhon-api.js" ||
        base === "marketing-material-register.html" ||
        base === "marketing-material-list.html" ||
        base === "marketing-material-shared.js" ||
        base === "marketing-material-register.js" ||
        base === "marketing-material-list.js" ||
        base === "marketing-material.css" ||
        base === "manifest.json"
    ) {
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        res.setHeader("Pragma", "no-cache");
    }
}

app.use(
    express.static(staticRoot, {
        index: "index.html",
        extensions: ["html"],
        setHeaders: setNoCacheGateHeaders
    })
);

app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    const filePath = path.join(staticRoot, req.path.endsWith("/") ? "index.html" : req.path);
    res.sendFile(filePath, (err) => {
        if (err) res.status(404).send("Not found");
    });
});

function envTrim(key) {
    return String(process.env[key] || "").trim();
}

function startMongoConnect() {
    if (!hasMongoConfig()) {
        console.error("[thejohn] MongoDB 환경 변수 없음 — MONGODB_USER/PASSWORD/HOST 또는 MONGODB_URI 필요");
        return;
    }
    if (envTrim("JWT_SECRET").length < 16) {
        console.error("[thejohn] JWT_SECRET(16자 이상) 없음 — 로그인 토큰 발급 불가");
    }
    connectDb()
        .then(function () {
            console.log("[thejohn] MongoDB connected");
            const { backfillSalesRecords, repairSalesRecords } = require("./lib/salesRecords");
            backfillSalesRecords(getDb())
                .then(function () {
                    return repairSalesRecords(getDb());
                })
                .then(function () {
                    const { scheduleMarketingMaterialPurge } = require("./lib/marketingMaterialPurge");
                    scheduleMarketingMaterialPurge(getDb);
                })
                .catch(function (err) {
                    console.error("[sales_records] backfill/repair", err.message);
                });
        })
        .catch(function (err) {
            console.error("[thejohn] MongoDB 연결 실패:", err.message);
            console.error(
                "[thejohn] → /api/health · /api/env-check 확인, Atlas 0.0.0.0/0, 비밀번호 일치"
            );
        });
}

process.on("uncaughtException", function (err) {
    console.error("[thejohn] uncaughtException:", err && err.stack ? err.stack : err);
});
process.on("unhandledRejection", function (reason) {
    console.error("[thejohn] unhandledRejection:", reason);
});

var server = app.listen(PORT, "0.0.0.0", function () {
    console.log("[thejohn] listening on port " + PORT);
    startMongoConnect();
});
server.on("error", function (err) {
    console.error("[thejohn] listen failed:", err.message);
    process.exit(1);
});
