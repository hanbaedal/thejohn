/**
 * 한국표준시(KST, UTC+9) 기준 날짜·시간 변환
 * 서버 OS 타임존(Render 등은 보통 UTC)과 무관하게 항상 KST 벽시계 값을 사용합니다.
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function toMs(ts) {
    return Number(ts) || Date.now();
}

function pad2(n) {
    return String(n).padStart(2, "0");
}

/** KST 벽시계 값 (y, m, d, h, mi, s) */
function kstParts(ts) {
    const k = new Date(toMs(ts) + KST_OFFSET_MS);
    return {
        y: k.getUTCFullYear(),
        m: k.getUTCMonth() + 1,
        d: k.getUTCDate(),
        h: k.getUTCHours(),
        mi: k.getUTCMinutes(),
        s: k.getUTCSeconds()
    };
}

/** 2026-12-09 */
function kstYmd(ts) {
    const p = kstParts(ts);
    return p.y + "-" + pad2(p.m) + "-" + pad2(p.d);
}

/** 20261209 */
function kstYmdCompact(ts) {
    const p = kstParts(ts);
    return "" + p.y + pad2(p.m) + pad2(p.d);
}

/** 2026.12.09 */
function kstYmdDot(ts) {
    const p = kstParts(ts);
    return p.y + "." + pad2(p.m) + "." + pad2(p.d);
}

/** 2026 년 12 월 09 일 */
function kstYmdKo(ts) {
    const p = kstParts(ts);
    return p.y + " 년 " + pad2(p.m) + " 월 " + pad2(p.d) + " 일";
}

/** 18:11:00 (24시간제) */
function kstTime24(ts) {
    const p = kstParts(ts);
    return pad2(p.h) + ":" + pad2(p.mi) + ":" + pad2(p.s);
}

/** 오후 06:11:00 */
function kstTimeKo(ts) {
    const p = kstParts(ts);
    const period = p.h < 12 ? "오전" : "오후";
    const h12 = p.h % 12 || 12;
    return period + " " + pad2(h12) + ":" + pad2(p.mi) + ":" + pad2(p.s);
}

/** 2026. 12. 9. 오후 6:11:00 */
function kstDateTimeKo(ts) {
    const p = kstParts(ts);
    const period = p.h < 12 ? "오전" : "오후";
    const h12 = p.h % 12 || 12;
    return (
        p.y +
        ". " +
        p.m +
        ". " +
        p.d +
        ". " +
        period +
        " " +
        h12 +
        ":" +
        pad2(p.mi) +
        ":" +
        pad2(p.s)
    );
}

module.exports = {
    KST_OFFSET_MS,
    kstParts,
    kstYmd,
    kstYmdCompact,
    kstYmdDot,
    kstYmdKo,
    kstTime24,
    kstTimeKo,
    kstDateTimeKo
};
