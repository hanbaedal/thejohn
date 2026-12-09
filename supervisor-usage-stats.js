(function () {
    var api = window.THEJHON_API;
    var Auth = window.THEJHON_AUTH;
    var statusEl = document.getElementById("sus-status");
    var summaryEl = document.getElementById("sus-summary");
    var truncatedEl = document.getElementById("sus-truncated");
    var staffEl = document.getElementById("sus-staff");
    var vendorsByAdminEl = document.getElementById("sus-vendors-by-admin");
    var vendorsEl = document.getElementById("sus-vendors");
    var guestsEl = document.getElementById("sus-guests");
    var recentEl = document.getElementById("sus-recent");
    var dateFromEl = document.getElementById("sus-date-from");
    var dateToEl = document.getElementById("sus-date-to");
    var visitPanelEl = document.getElementById("sus-visit-stats");
    var visitKpisEl = document.getElementById("svs-kpis");
    var visitStaffKpiEl = document.getElementById("svs-staff-kpi");
    var visitTrendEl = document.getElementById("svs-trend");

    function bindDatePickerOpen(el) {
        if (!el) return;
        function openPicker() {
            try {
                if (typeof el.showPicker === "function") el.showPicker();
            } catch (e) {}
        }
        el.addEventListener("click", openPicker);
        el.addEventListener("focus", openPicker);
    }

    function escapeHtml(s) {
        return String(s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }

    function formatDuration(ms) {
        var n = Math.max(0, Number(ms) || 0);
        if (!n) return "0분";
        var sec = Math.round(n / 1000);
        if (sec < 60) return sec + "초";
        var min = Math.round(n / 60000);
        if (min < 60) return min + "분";
        var h = Math.floor(min / 60);
        var rm = min % 60;
        return h + "시간 " + rm + "분";
    }

    function kstYmd(d) {
        return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d || new Date());
    }

    function formatDateTime(ts) {
        if (!ts) return "—";
        var d = new Date(ts);
        var ymd = kstYmd(d);
        var hm = new Intl.DateTimeFormat("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
            timeZone: "Asia/Seoul"
        }).format(d);
        return ymd + " " + hm;
    }

    function roleLabel(role) {
        if (role === "supervisor") return "슈퍼바이저";
        if (role === "admin") return "관리자";
        return role || "—";
    }

    function setStatus(msg, err) {
        if (!statusEl) return;
        statusEl.textContent = msg || "";
        statusEl.className = "shub-status" + (err ? " shub-status--err" : "");
    }

    function defaultDates() {
        var now = new Date();
        var to = kstYmd(now);
        var fromD = new Date(now);
        fromD.setDate(fromD.getDate() - 30);
        if (dateFromEl && !dateFromEl.value) dateFromEl.value = kstYmd(fromD);
        if (dateToEl && !dateToEl.value) dateToEl.value = to;
    }

    function renderSummary(sum) {
        if (!summaryEl) return;
        sum = sum || {};
        summaryEl.hidden = false;
        summaryEl.innerHTML =
            '<span class="shub-cat--staff"><strong>관리자</strong> 로그인 ' +
            escapeHtml(String(sum.staffLogins || 0)) +
            " · 방문 " +
            escapeHtml(String(sum.staffPageViews || 0)) +
            " · " +
            escapeHtml(formatDuration(sum.staffDurationMs)) +
            "</span>" +
            '<span class="shub-cat--vendor"><strong>업체</strong> 로그인 ' +
            escapeHtml(String(sum.vendorLogins || 0)) +
            " · 방문 " +
            escapeHtml(String(sum.vendorPageViews || 0)) +
            " · " +
            escapeHtml(formatDuration(sum.vendorDurationMs)) +
            "</span>" +
            '<span class="shub-cat--guest"><strong>게스트</strong> 로그인 ' +
            escapeHtml(String(sum.guestLogins || 0)) +
            " · 방문 " +
            escapeHtml(String(sum.guestPageViews || 0)) +
            " · " +
            escapeHtml(formatDuration(sum.guestDurationMs)) +
            "</span>";
    }

    function usageCells(row) {
        return (
            "<td>" +
            escapeHtml(row.label || row.userId) +
            "</td><td>" +
            escapeHtml(row.userId || "") +
            "</td><td>" +
            escapeHtml(String(row.loginCount || 0)) +
            "</td><td>" +
            escapeHtml(String(row.pageViews || 0)) +
            "</td><td>" +
            escapeHtml(String(row.sessionCount || 0)) +
            "</td><td>" +
            escapeHtml(formatDuration(row.totalDurationMs)) +
            "</td><td>" +
            escapeHtml(formatDuration(row.avgSessionMs)) +
            "</td><td>" +
            escapeHtml(formatDateTime(row.lastLoginAt)) +
            "</td>"
        );
    }

    function renderStaff(rows) {
        if (!staffEl) return;
        if (!rows.length) {
            staffEl.innerHTML = '<p class="am-list-empty">기록이 없습니다.</p>';
            return;
        }
        staffEl.innerHTML =
            '<table class="shub-table"><thead><tr>' +
            "<th>구분</th><th>이름</th><th>아이디</th><th>로그인</th><th>페이지 방문</th>" +
            "<th>세션</th><th>총 머무른 시간</th><th>평균 세션</th><th>마지막 로그인</th>" +
            "</tr></thead><tbody>" +
            rows
                .map(function (r) {
                    return (
                        "<tr><td>" +
                        escapeHtml(roleLabel(r.role)) +
                        "</td>" +
                        usageCells(r) +
                        "</tr>"
                    );
                })
                .join("") +
            "</tbody></table>";
    }

    function renderVendors(rows) {
        if (!vendorsEl) return;
        if (!rows.length) {
            vendorsEl.innerHTML = '<p class="am-list-empty">기록이 없습니다.</p>';
            return;
        }
        vendorsEl.innerHTML =
            '<table class="shub-table"><thead><tr>' +
            "<th>담당 관리자</th><th>이름</th><th>아이디</th><th>로그인</th><th>페이지 방문</th>" +
            "<th>세션</th><th>총 머무른 시간</th><th>평균 세션</th><th>마지막 로그인</th>" +
            "</tr></thead><tbody>" +
            rows
                .map(function (r) {
                    return (
                        "<tr><td>" +
                        escapeHtml(r.adminName || r.vendorRegisteredBy || "—") +
                        "</td>" +
                        usageCells(r) +
                        "</tr>"
                    );
                })
                .join("") +
            "</tbody></table>";
    }

    function renderVendorsByAdmin(groups) {
        if (!vendorsByAdminEl) return;
        if (!groups.length) {
            vendorsByAdminEl.innerHTML = '<p class="am-list-empty">기록이 없습니다.</p>';
            return;
        }
        vendorsByAdminEl.innerHTML =
            '<table class="shub-table"><thead><tr>' +
            "<th>담당 관리자</th><th>업체 수</th><th>로그인</th><th>페이지 방문</th><th>총 머무른 시간</th>" +
            "</tr></thead><tbody>" +
            groups
                .map(function (g) {
                    return (
                        "<tr><td>" +
                        escapeHtml(g.adminName || g.adminLoginId) +
                        "</td><td>" +
                        escapeHtml(String(g.vendorCount || 0)) +
                        "</td><td>" +
                        escapeHtml(String(g.loginCount || 0)) +
                        "</td><td>" +
                        escapeHtml(String(g.pageViews || 0)) +
                        "</td><td>" +
                        escapeHtml(formatDuration(g.totalDurationMs)) +
                        "</td></tr>"
                    );
                })
                .join("") +
            "</tbody></table>";
    }

    function renderGuests(rows) {
        if (!guestsEl) return;
        if (!rows.length) {
            guestsEl.innerHTML = '<p class="am-list-empty">기록이 없습니다.</p>';
            return;
        }
        guestsEl.innerHTML =
            '<table class="shub-table"><thead><tr>' +
            "<th>이름</th><th>아이디</th><th>로그인</th><th>페이지 방문</th>" +
            "<th>세션</th><th>총 머무른 시간</th><th>평균 세션</th><th>마지막 로그인</th>" +
            "</tr></thead><tbody>" +
            rows
                .map(function (r) {
                    return "<tr>" + usageCells(r) + "</tr>";
                })
                .join("") +
            "</tbody></table>";
    }

    function kindLabel(kind) {
        if (kind === "staff_login") return "관리자 로그인";
        if (kind === "vendor_login") return "업체 로그인";
        if (kind === "guest_login") return "게스트 로그인";
        if (kind === "session_end") return "세션 종료";
        if (kind === "page_view") return "페이지 방문";
        return kind || "—";
    }

    function renderRecent(rows) {
        if (!recentEl) return;
        if (!rows.length) {
            recentEl.innerHTML = '<p class="am-list-empty">기록이 없습니다.</p>';
            return;
        }
        recentEl.innerHTML =
            '<table class="shub-table"><thead><tr>' +
            "<th>날짜</th><th>시간</th><th>구분</th><th>내용</th><th>페이지</th>" +
            "</tr></thead><tbody>" +
            rows
                .map(function (it) {
                    return (
                        "<tr><td>" +
                        escapeHtml(it.date) +
                        "</td><td>" +
                        escapeHtml(it.time) +
                        "</td><td>" +
                        escapeHtml(kindLabel(it.kind)) +
                        "</td><td>" +
                        escapeHtml(it.label || it.userId || "—") +
                        "</td><td>" +
                        escapeHtml(it.page || "—") +
                        "</td></tr>"
                    );
                })
                .join("") +
            "</tbody></table>";
    }

    function formatNum(n) {
        return (Number(n) || 0).toLocaleString("ko-KR");
    }

    function renderVisitStats(data) {
        if (!visitPanelEl || !visitKpisEl || !visitStaffKpiEl || !visitTrendEl || !data) return;
        visitPanelEl.hidden = false;
        var cards = [
            { label: "오늘 공개 방문자(UV)", value: data.todayPublicUv },
            { label: "오늘 공개 페이지뷰(PV)", value: data.todayPublicPv },
            { label: "최근 7일 공개 방문자", value: data.last7dPublicUv },
            { label: "최근 30일 공개 방문자", value: data.last30dPublicUv },
            { label: "누적 공개 페이지뷰(PV)", value: data.totalPublicPv },
            { label: "누적 공개 방문자(UV)", value: data.totalPublicUv }
        ];
        visitKpisEl.innerHTML = cards
            .map(function (c) {
                return (
                    '<div class="svs-card"><div class="svs-card__label">' +
                    escapeHtml(c.label) +
                    '</div><div class="svs-card__value">' +
                    escapeHtml(formatNum(c.value)) +
                    "</div></div>"
                );
            })
            .join("");

        visitStaffKpiEl.innerHTML =
            '<div class="svs-card svs-card--wide"><div class="svs-card__label">누적 관리자·업체 페이지뷰</div><div class="svs-card__value">' +
            escapeHtml(formatNum(data.totalStaffPv)) +
            "</div></div>";

        var daily = data.daily30 || [];
        var maxTotal = 1;
        daily.forEach(function (d) {
            var total = (d.publicPv || 0) + (d.staffPv || 0) + (d.supervisorPv || 0);
            if (total > maxTotal) maxTotal = total;
        });

        var legendHtml =
            '<div class="svs-legend">' +
            '<span class="svs-legend__item"><i class="svs-legend__dot svs-trend__bar--pub"></i>공개</span>' +
            '<span class="svs-legend__item"><i class="svs-legend__dot svs-trend__bar--staff"></i>관리자·업체</span>' +
            '<span class="svs-legend__item"><i class="svs-legend__dot svs-trend__bar--supervisor"></i>슈퍼바이저</span>' +
            "</div>";

        visitTrendEl.innerHTML =
            legendHtml +
            daily
                .map(function (d) {
                    var pubPv = d.publicPv || 0;
                    var stfPv = d.staffPv || 0;
                    var supPv = d.supervisorPv || 0;
                    var uv = d.publicUv || 0;
                    var pubPct = maxTotal ? (pubPv / maxTotal) * 100 : 0;
                    var stfPct = maxTotal ? (stfPv / maxTotal) * 100 : 0;
                    var supPct = maxTotal ? (supPv / maxTotal) * 100 : 0;
                    return (
                        '<div class="svs-trend__row">' +
                        '<span class="svs-trend__date">' +
                        escapeHtml(d.label || "") +
                        "</span>" +
                        '<div class="svs-trend__track">' +
                        '<span class="svs-trend__bar svs-trend__bar--pub" style="width:' +
                        pubPct.toFixed(2) +
                        '%"></span>' +
                        '<span class="svs-trend__bar svs-trend__bar--staff" style="width:' +
                        stfPct.toFixed(2) +
                        '%"></span>' +
                        '<span class="svs-trend__bar svs-trend__bar--supervisor" style="width:' +
                        supPct.toFixed(2) +
                        '%"></span>' +
                        "</div>" +
                        '<span class="svs-trend__nums">' +
                        escapeHtml(formatNum(uv)) +
                        " · " +
                        escapeHtml(formatNum(pubPv)) +
                        "/" +
                        escapeHtml(formatNum(stfPv)) +
                        "/" +
                        escapeHtml(formatNum(supPv)) +
                        "</span>" +
                        "</div>"
                    );
                })
                .join("");
    }

    function loadVisitStats() {
        if (!api || !api.getSupervisorVisitStats) return;
        api.getSupervisorVisitStats()
            .then(function (data) {
                if (data && data.ok !== false) renderVisitStats(data);
            })
            .catch(function () {});
    }

    function load() {
        var dateFrom = String((dateFromEl && dateFromEl.value) || "").trim();
        var dateTo = String((dateToEl && dateToEl.value) || "").trim();
        if (dateFrom && dateTo && dateFrom > dateTo) {
            setStatus("시작일이 종료일보다 늦을 수 없습니다.", true);
            return;
        }
        setStatus("조회 중…");
        api.getSupervisorUsageStats({ dateFrom: dateFrom, dateTo: dateTo })
            .then(function (data) {
                renderSummary(data.summary);
                if (truncatedEl) truncatedEl.hidden = !data.truncated;
                renderStaff(data.staff || []);
                renderVendorsByAdmin(data.vendorsByAdmin || []);
                renderVendors(data.vendors || []);
                renderGuests(data.guests || []);
                renderRecent(data.recent || []);
                var total =
                    (data.staff || []).length +
                    (data.vendors || []).length +
                    (data.guests || []).length;
                setStatus("이용자 " + total + "명 집계 완료", false);
            })
            .catch(function (err) {
                setStatus((err && err.message) || "조회 실패", true);
            });
    }

    if (!Auth || !Auth.isSupervisorStaff || !Auth.isSupervisorStaff()) {
        setStatus("슈퍼바이저만 이용할 수 있습니다.", true);
        return;
    }
    if (Auth.normalizeLegacySession) Auth.normalizeLegacySession();
    defaultDates();
    bindDatePickerOpen(dateFromEl);
    bindDatePickerOpen(dateToEl);
    document.getElementById("sus-search").addEventListener("click", load);
    if (dateFromEl) dateFromEl.addEventListener("change", load);
    if (dateToEl) dateToEl.addEventListener("change", load);
    loadVisitStats();
    load();
})();
