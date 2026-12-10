(function (window, $) {
    var APP = $.extend(true, window.APP, {
        _platform: "web",
        _socialAuthCallbackId: 0,
        oauthResponse: function (type, urlWithCode) {
            var urlParams = APP.getUrlParams(urlWithCode);
            var data = {
                type: type,
                code: urlParams.code,
                platform: APP._platform
            };

            /*if (type == APP.LOGIN_TYPE_TWITTER) {
                data.token = urlParams.oauth_token;
                data.verifier = urlParams.oauth_verifier;
            }*/

            data["refLink"] = APP.getRefLinkData();
            data["socialId"] = APP.getSocialId();
            data.callbackId = APP._socialAuthCallbackId;
            APP.auth(data);
            APP._socialAuthCallbackId = null;
        },
        onInit: function () {
            TRACKER.init(APP._platform, APP.getSocialId());

            APP.embedScript("https://static.xsolla.com/embed/paystation/1.0.7/widget.min.js", "paystation");
            APP.embedScript("js/xsolla.js", "xsolla");
            APP.embedClient("unityContent");

            var token = Data.get("token");
            var forceLogin = Data.get("forceLogin") == "true";
            var loginToken = "login_token" in urlParams ? urlParams.login_token : null;
            var linkToken = "linkToken" in urlParams ? urlParams.linkToken : null;
            if (loginToken && loginToken.match(/[0-9a-zA-Z]{10,50}/)) {
                token = loginToken;
            }
            if (token && (linkToken || loginToken || forceLogin)) {
                Data.set("forceLogin", false);
                APP.startGame(token);
            } else {
                if (!token) {
                    $("#signin_panel").css({"visibility": "visible"})
                }
            }
        },
        openNewWin: function (url, onCloseHandler) {
            var wnd = window.open("", "new", "width=800,height=600,resizable=yes,toolbar=no,location=no,menubar=no,status=no,directories");
            if (wnd && url) {
                wnd.location.href = url;
            }
            if (onCloseHandler) {
                var windowCheckInterval = setInterval(
                    function () {
                        if (!wnd || wnd.closed) {
                            clearInterval(windowCheckInterval);
                            onCloseHandler();
                        }
                    }, 300);
            }
            return wnd;
        },
        loginSocial: function (pLoginType, callbackId) {
            APP._socialAuthCallbackId = callbackId;
            var url = location.protocol + '//' + location.hostname;
            var wnd = APP.openNewWin();
            if (wnd) {
                if (pLoginType === APP.LOGIN_TYPE_APPLE) {
                    wnd.location.href = 'https://appleid.apple.com/auth/authorize?client_id=com.littlebigsnake.livesignin&redirect_uri=' + url + '/auth_apple.html&response_type=code' + '&response_mode=query';
                    return;
                }
                $.ajax({
                    type: "GET",
                    url: "/oauth_request_token?type=" + pLoginType,
                    cache: false,
                    success: function (token) {
                        if (token) {
                            switch (pLoginType) {
                                case APP.LOGIN_TYPE_VK:
                                    wnd.location.href = 'https://oauth.vk.ru/authorize?client_id=' + token + '&display=page&redirect_uri=' + url + '/auth_vk.html&scope=friends&response_type=code&v=5.67';
                                    break;
                                case APP.LOGIN_TYPE_FB:
                                    wnd.location.href = 'https://www.facebook.com/dialog/oauth?client_id=' + token + '&redirect_uri=' + url + '/auth_fb.html&response_type=code&scope=public_profile';
                                    break;
                                case APP.LOGIN_TYPE_GOOGLE:
                                    wnd.location.href = 'https://accounts.google.com/o/oauth2/auth?redirect_uri=' + url + '/auth_google.html&response_type=code&client_id=' + token + '&scope=https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile';
                                    break;
                                case APP.LOGIN_TYPE_TWITTER:
                                    var randomStr = Math.floor(Math.random() * 99999999).toString() + new Date().getTime().toString();
                                    wnd.location.href = "https://x.com/i/oauth2/authorize?response_type=code&client_id=" + token + "&redirect_uri=" + url + "/auth_twitter.html&state=" + randomStr + "&code_challenge=challenge&code_challenge_method=plain&scope=tweet.read%20users.read%20offline.access";
                            }
                        } else {
                            wnd.close();
                        }
                    },
                    error: function () {
                        console.log("[APP.loginSocial] twitter_request_token error");
                        wnd.close();
                    }
                });
            }
        },
        share: function (pType, pUrl, pImageUrl, pTitle, pMessage) {
            var url;

            var u = window.location.href;
            u = u.substring(0, u.lastIndexOf("/"));
            if (!pUrl) {
                pUrl = u;
            }
            switch (pType) {
                case APP.LOGIN_TYPE_VK:
                    url = '//vk.ru/share.php?';
                    url += 'url=' + encodeURIComponent(pUrl);
                    url += '&title=' + encodeURIComponent(pMessage);
                    url += '&description=' + encodeURIComponent(pMessage);
                    url += '&image=' + encodeURIComponent(u + "/img/" + pImageUrl);
                    url += '&noparse=true';
                    break;
                case APP.LOGIN_TYPE_FB:
                    url = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(u + "/sharings/" + pUrl);
                    break;
            }
            if (url) {
                APP.openNewWin(url, APP.shareResponse);
            }
        },
        shareResponse: function () {
            UnityBridge.call("shareResponse", true);
        },
        getSocialId: function () {
            var id = Data.get("unique_user_id");
            if (!id) {
                id = Math.floor(Math.random() * 99999999) + "." + new Date().getTime();
                Data.set("unique_user_id", id);
            }
            return id;
        },
        updateBannerVisibility: function () {
            try {
                if (!window.ADS_BANNER) return;
                if (urlParams && urlParams.hideStaticBanners) {
                    return;
                }
                var staticIds = ADS_BANNER.getStaticBannerIds();
                var isClientScreen = APP._screenType == APP.SCREEN_CLIENT;
                for (var i = 0; i < staticIds.length; i++) {
                    var bannerId = staticIds[i];
                    var banner = ADS_BANNER.getBannerData(bannerId).ui;
                    if (banner.length > 0) {
                        if (isClientScreen) {
                            ADS_BANNER.removeById(bannerId);
                        } else {
                            if (!ADS_BANNER.isBannerInited(bannerId)) {
                                ADS_BANNER.showById(bannerId);
                            }
                        }
                    }
                }
            } catch (e) {
                console.log(e);
            }
        },
        onAggregatorInited: function (type, aggregator) {
            console.log("[APP] [web] onAggregatorInited", type, aggregator);
            APP.updateBannerVisibility();
        }
    });
    APP.init($);
})(window, jQuery);