const express = require("express");
const { signToken, extractBearer, verifyToken, requireRole } = require("../middleware/auth");
const { getDb, isDbReady } = require("../db");
const { resolveFormLogin, findVendorByLoginId, findStaffByLoginId } = require("../lib/loginResolve");
const {
    findStaffById,
    findStaffByAuthUser,
    updateStaffSelfAccount,
    checkStaffLoginId
} = require("../lib/staff");
const { toPublic, F: VF, getCompanyName: getVendorCompanyName } = require("../lib/vendorFields");
const {
    toPublic: toPublicStaff,
    staffOrderEnabledFromDoc,
    getCompanyName: getStaffCompanyName
} = require("../lib/staffFields");
const { vendorCanPlaceOrders } = require("../lib/orderAccess");
const { findStaffByRegisteredBy } = require("../lib/staffRegisteredBy");
const { logStaffLogin, logVendorLogin, logSessionEnd } = require("../lib/accessLog");
const {
    assertCanStartLogin,
    assignLoginSession,
    verifyAuthSession,
    clearLoginSession,
    sessionEnforced
} = require("../lib/sessionControl");

const router = express.Router();

function normalizeFooterStaffLoginId(loginIdRaw) {
    var id = String(loginIdRaw || "thejohn").trim();
    var idn = id.toLowerCase();
    return idn === "thejhon" ? "thejohn" : id || "thejohn";
}

router.post("/login", async (req, res) => {
    try {
        const loginId = String(req.body.loginId || "").trim();
        const password = String(req.body.password || "").trim();
        if (!loginId || !password) {
            return res.status(400).json({ ok: false, error: "아이디와 비밀번호를 입력해 주세요." });
        }

        const result = await resolveFormLogin(loginId, password);
        if (!result.ok) {
            if (result.reason === "NOT_REGISTERED") {
                const hint =
                    "업체등록에서 만든 아이디·비밀번호로 로그인해 주세요. 등록되지 않은 아이디면 관리자에게 문의하세요.";
                return res.status(404).json({
                    ok: false,
                    code: "NOT_REGISTERED",
                    error: "더존 관리자에게 회원 등록을 요청해야 합니다.",
                    hint: hint
                });
            }
            if (result.reason === "VENDOR_NO_PASSWORD") {
                return res.status(401).json({
                    ok: false,
                    code: "VENDOR_NO_PASSWORD",
                    error: "비밀번호가 설정되지 않은 업체 계정입니다.",
                    hint: "관리자에게 업체 수정 화면에서 비밀번호를 다시 설정해 달라고 요청해 주세요."
                });
            }
            const vendorDoc = await findVendorByLoginId(loginId);
            const hint = vendorDoc
                ? "업체등록 시 설정한 비밀번호(8~16자)를 그대로 입력해 주세요. 아이디·비밀번호 앞뒤 공백은 제외됩니다."
                : "아이디와 비밀번호를 다시 확인해 주세요.";
            return res.status(401).json({
                ok: false,
                code: "BAD_PASSWORD",
                error: "아이디 또는 비밀번호가 올바르지 않습니다.",
                hint: hint
            });
        }

        const tokenPayload = { role: result.role, userId: result.userId };
        if (result.vendorGrade) tokenPayload.vendorGrade = result.vendorGrade;
        if (result.vendorRegisteredBy) tokenPayload.vendorRegisteredBy = result.vendorRegisteredBy;
        if (result.vendorOrderEnabled) tokenPayload.vendorOrderEnabled = true;
        if (result.role === "admin") tokenPayload.staffOrderEnabled = true;
        else if (result.staffOrderEnabled) tokenPayload.staffOrderEnabled = true;

        if (isDbReady()) {
            const sessionGate = await assertCanStartLogin(result.role, result.userId);
            if (!sessionGate.ok) {
                const status = sessionGate.code === "ALREADY_LOGGED_IN" ? 409 : 403;
                return res.status(status).json({
                    ok: false,
                    code: sessionGate.code,
                    error: sessionGate.error,
                    activeSessions: sessionGate.activeSessions,
                    maxSessions: sessionGate.maxSessions
                });
            }
            if (sessionEnforced(result.role)) {
                const sid = await assignLoginSession(result.role, result.userId, sessionGate.resolved);
                if (sid) tokenPayload.sid = sid;
            }
        }

        let token;
        try {
            token = signToken(tokenPayload);
        } catch (signErr) {
            if (signErr && /JWT_SECRET/i.test(String(signErr.message || ""))) {
                return res.status(503).json({
                    ok: false,
                    code: "NO_JWT_SECRET",
                    error: "서버 로그인 설정(JWT_SECRET)이 없습니다.",
                    hint: "Render Environment에 JWT_SECRET(32자 이상 랜덤 문자열)을 추가한 뒤 재배포해 주세요."
                });
            }
            throw signErr;
        }
        if (isDbReady()) {
            const db = getDb();
            if (result.role === "vendor") {
                logVendorLogin(
                    db,
                    result.userId,
                    result.vendorRegisteredBy || "",
                    result.companyName || result.userId
                ).catch(function (e) {
                    console.warn("[thejohn] login access log:", e.message);
                });
            } else if (result.role === "admin" || result.role === "supervisor") {
                logStaffLogin(
                    db,
                    result.role,
                    result.userId,
                    result.companyName || result.displayName || result.userId
                ).catch(function (e) {
                    console.warn("[thejohn] login access log:", e.message);
                });
            }
        }
        return res.json({
            ok: true,
            role: result.role,
            userId: result.userId,
            companyName: result.companyName || "",
            displayName: result.companyName || result.displayName || result.userId,
            vendorGrade: result.vendorGrade || "",
            vendorRegisteredBy: result.vendorRegisteredBy || "",
            vendorRegisteredByName: result.vendorRegisteredByName || result.brandCompanyName || "",
            brandCompanyName: result.brandCompanyName || result.vendorRegisteredByName || "",
            vendorOrderEnabled: !!result.vendorOrderEnabled,
            staffOrderEnabled: result.role === "admin" || !!result.staffOrderEnabled,
            vendorProfiles: result.vendorProfiles || [],
            vendorMgrName: result.vendorMgrName || "",
            vendorMgrTel: result.vendorMgrTel || "",
            vendorMgrEmail: result.vendorMgrEmail || "",
            stLogo: result.stLogo || "",
            token
        });
    } catch (e) {
        console.error("POST /api/auth/login", e);
        return res.status(500).json({ ok: false, error: "로그인 처리 중 오류가 발생했습니다." });
    }
});

/** 업체 로그인 — 장바구니·주문 담당자 표시용 (비밀번호 제외) */
router.get("/vendor-profile", requireRole("vendor"), async function (req, res) {
    try {
        const { findAllVendorsByLoginId } = require("../lib/vendorLookup");
        const { resolveVendorOrderContact } = require("../lib/vendorOrderContact");
        const allVendors = await findAllVendorsByLoginId(req.auth.userId || "");
        if (!allVendors.length) {
            const vendor = await findVendorByLoginId(req.auth.userId || "");
            if (!vendor) {
                return res.status(404).json({ ok: false, error: "업체 정보를 찾을 수 없습니다." });
            }
            allVendors.push(vendor);
        }
        const contact = resolveVendorOrderContact(allVendors);
        const base = toPublic(contact.vendor || allVendors[0]);
        if (!base) {
            return res.status(404).json({ ok: false, error: "업체 정보를 찾을 수 없습니다." });
        }
        base.vn_mgr_name = contact.mgrName;
        base.vn_mgr_tel = contact.mgrTel;
        base.vn_mgr_email = contact.mgrEmail;
        if (contact.company) base.vn_company = contact.company;
        return res.json({ ok: true, item: base });
    } catch (e) {
        console.error("GET /api/auth/vendor-profile", e);
        return res.status(500).json({ ok: false, error: "업체 정보를 불러오지 못했습니다." });
    }
});

/**
 * 회사소개 이미지 — 장별 JPEG (img src 병렬·캐시, MongoDB $slice로 1장만 조회)
 * 로그인 시 ?access=JWT (상품 thumb.jpg와 동일)
 */
router.get("/company-intro/:index", async function (req, res) {
    try {
        const { serveCompanyIntroJpeg } = require("../lib/companyIntroServe");
        await serveCompanyIntroJpeg(req, res);
    } catch (e) {
        console.error("GET /api/auth/company-intro/:index", e);
        if (!res.headersSent) res.status(500).end();
    }
});

/** 비로그인 푸터 — 기본 staff(기본 thejohn, 환경변수 DEFAULT_FOOTER_STAFF_ID로 변경) */
router.get("/public-footer-staff", async function (_req, res) {
    try {
        var loginHint = normalizeFooterStaffLoginId(
            process.env.DEFAULT_FOOTER_STAFF_ID || "thejohn"
        );
        var staff = await findStaffByLoginId(loginHint, { light: true });
        if (!staff) {
            return res.status(404).json({ ok: false, error: "기본 관리자 정보를 찾을 수 없습니다." });
        }
        return res.json({ ok: true, item: toPublicStaff(staff, { light: true }) });
    } catch (e) {
        console.error("GET /api/auth/public-footer-staff", e);
        return res.status(500).json({ ok: false, error: "관리자 정보를 불러오지 못했습니다." });
    }
});

/** 로그인 사용자 footer — staff 컬렉션 (관리자·슈퍼바이저: 본인, 업체: 등록 담당 관리자) */
router.get("/staff-profile", requireRole("admin", "supervisor", "vendor"), async function (req, res) {
    try {
        let staffLoginId = "";
        if (req.auth.role === "vendor") {
            const vendor = await findVendorByLoginId(req.auth.userId || "");
            if (!vendor) {
                return res.status(404).json({ ok: false, error: "업체 정보를 찾을 수 없습니다." });
            }
            staffLoginId = String(vendor[VF.registeredBy] || req.auth.vendorRegisteredBy || "").trim();
            if (!staffLoginId) {
                return res.status(404).json({ ok: false, error: "등록 담당 관리자 정보가 없습니다." });
            }
        } else {
            staffLoginId = String(req.auth.userId || "").trim();
        }

        const profileSection = String(req.query.section || "").trim();
        const profileFull = req.query.full === "1";
        const loadOpts = profileSection === "company-intro"
            ? { section: "company-intro" }
            : profileFull
              ? { full: true }
              : { light: true };
        let staff = await findStaffById(staffLoginId, loadOpts);
        if (!staff) staff = await findStaffByLoginId(staffLoginId, loadOpts);
        if (!staff) staff = await findStaffByRegisteredBy(staffLoginId, loadOpts);
        if (!staff) {
            return res.status(404).json({ ok: false, error: "관리자 정보를 찾을 수 없습니다." });
        }
        const includePassword =
            !profileSection &&
            (req.auth.role === "admin" || req.auth.role === "supervisor");
        const introOnly = profileSection === "company-intro";
        return res.json({
            ok: true,
            item: toPublicStaff(staff, {
                includePassword,
                light: !profileFull && !introOnly
            })
        });
    } catch (e) {
        console.error("GET /api/auth/staff-profile", e);
        return res.status(500).json({ ok: false, error: "관리자 정보를 불러오지 못했습니다." });
    }
});

/** 로그인 관리자·슈퍼바이저 — 본인 프로필 수정 */
router.put("/staff-profile", requireRole("admin", "supervisor"), async function (req, res) {
    try {
        if (req.auth.role !== "admin" && req.auth.role !== "supervisor") {
            return res.status(403).json({ ok: false, error: "관리자만 수정할 수 있습니다." });
        }
        const result = await updateStaffSelfAccount(req.auth.userId || "", req.body || {});
        return res.json({
            ok: true,
            staff: result,
            loginIdChanged: !!result.loginIdChanged,
            loginIdMigration: result.loginIdMigration || null
        });
    } catch (e) {
        const msg = e.message || "수정에 실패했습니다.";
        const code = msg.includes("찾을") ? 404 : msg.includes("이미") ? 409 : 400;
        console.error("PUT /api/auth/staff-profile", e);
        return res.status(code).json({ ok: false, error: msg });
    }
});

/** 본인 아이디 변경 시 중복 검사 (관리자·슈퍼바이저) */
router.get("/check-staff-login-id", requireRole("admin", "supervisor"), async function (req, res) {
    try {
        const loginId = String(req.query.loginId || "").trim();
        let excludeId = req.query.excludeId ? String(req.query.excludeId) : "";
        if (!excludeId) {
            const self = await findStaffByAuthUser(req.auth.userId || "");
            if (self) excludeId = self.id;
        }
        const result = await checkStaffLoginId(loginId, excludeId);
        return res.json({ ok: true, ...result });
    } catch (e) {
        console.error("GET /api/auth/check-staff-login-id", e);
        return res.status(500).json({ ok: false, error: "아이디 확인에 실패했습니다." });
    }
});

router.post("/logout", async function (req, res) {
    try {
        const token = extractBearer(req);
        if (token && isDbReady()) {
            try {
                const payload = verifyToken(token);
                await clearLoginSession(payload);
                logSessionEnd(getDb(), payload).catch(function (e) {
                    console.warn("[thejohn] logSessionEnd:", e.message);
                });
            } catch (e) {}
        }
        return res.json({ ok: true });
    } catch (e) {
        console.error("POST /api/auth/logout", e);
        return res.status(500).json({ ok: false, error: "로그아웃 처리 중 오류가 발생했습니다." });
    }
});

router.get("/session", async function (req, res) {
    const token = extractBearer(req);
    if (!token) {
        return res.json({ ok: true, loggedIn: false, error: "토큰 없음" });
    }
    try {
        const payload = verifyToken(token);
        if (sessionEnforced(payload.role) && isDbReady()) {
            const valid = await verifyAuthSession(payload);
            if (!valid) {
                return res.json({
                    ok: true,
                    loggedIn: false,
                    code: "SESSION_INVALID",
                    error: "다른 곳에서 로그인되었거나 접속이 종료되었습니다."
                });
            }
        }
        var vendorOrderEnabled = !!payload.vendorOrderEnabled;
        var staffOrderEnabled = payload.role === "admin";
        var vendorProfiles = [];
        var vendorMgrName = "";
        var vendorMgrTel = "";
        var vendorMgrEmail = "";
        var effectiveRole = String(payload.role || "").trim();
        var companyName = "";
        var brandCompanyName = "";
        var displayName = "";
        if (isDbReady()) {
            try {
                if (payload.role === "vendor") {
                    const { findAllVendorsByLoginId, vendorProfilesFromDocs } = require("../lib/vendorLookup");
                    const { resolveVendorOrderContact } = require("../lib/vendorOrderContact");
                    const allVendors = await findAllVendorsByLoginId(payload.userId || "");
                    vendorOrderEnabled = allVendors.length > 0;
                    vendorProfiles = vendorProfilesFromDocs(allVendors);
                    const contact = resolveVendorOrderContact(allVendors);
                    vendorMgrName = contact.mgrName || "";
                    vendorMgrTel = contact.mgrTel || "";
                    vendorMgrEmail = contact.mgrEmail || "";
                    const vendor = contact.vendor || allVendors[0] || (await findVendorByLoginId(payload.userId || ""));
                    if (vendor) {
                        companyName = getVendorCompanyName(vendor);
                        brandCompanyName = String(vendor[VF.registeredByName] || "").trim();
                        if (!brandCompanyName) {
                            const regBy = String(
                                vendor[VF.registeredBy] || payload.vendorRegisteredBy || ""
                            ).trim();
                            if (regBy) {
                                let adminStaff = await findStaffByLoginId(regBy);
                                if (!adminStaff) adminStaff = await findStaffByRegisteredBy(regBy);
                                if (adminStaff) {
                                    brandCompanyName = getStaffCompanyName(adminStaff) || "";
                                }
                            }
                        }
                        displayName = companyName || payload.userId || "";
                    }
                } else if (payload.role === "admin" || payload.role === "supervisor") {
                    const staff = await findStaffByLoginId(payload.userId || "");
                    if (staff) {
                        const dbRole = String(staff.role || "").trim().toLowerCase();
                        if (dbRole === "admin" || dbRole === "supervisor") {
                            effectiveRole = dbRole;
                        }
                        staffOrderEnabled = effectiveRole === "admin";
                        companyName = getStaffCompanyName(staff);
                        brandCompanyName = companyName;
                        displayName = companyName || payload.userId || "";
                    } else {
                        staffOrderEnabled = false;
                    }
                }
            } catch (refreshErr) {
                console.warn("[auth] session permission refresh:", refreshErr.message);
            }
        }
        return res.json({
            ok: true,
            loggedIn: true,
            role: effectiveRole,
            userId: payload.userId,
            vendorGrade: payload.vendorGrade || "",
            vendorRegisteredBy: payload.vendorRegisteredBy || "",
            vendorOrderEnabled: vendorOrderEnabled,
            staffOrderEnabled: staffOrderEnabled,
            vendorProfiles: vendorProfiles,
            vendorMgrName: vendorMgrName,
            vendorMgrTel: vendorMgrTel,
            vendorMgrEmail: vendorMgrEmail,
            companyName: companyName,
            brandCompanyName: brandCompanyName,
            displayName: displayName
        });
    } catch (e) {
        return res.json({ ok: true, loggedIn: false, error: "세션이 만료되었습니다." });
    }
});

module.exports = router;
