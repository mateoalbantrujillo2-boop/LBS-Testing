(function (window, $) {
    var APP = $.extend(true, window.APP, {
        _platform: "vk",
        hasPurchases: true,
        banner: null,
        _hasVip: true,
        _bannerAggregatorInited: false,
        _isBannerShowed: false,
        _isMetagameFriendsGot: false,
        _mainId: "screen-client",
        onInit: function () {
            var hasLangData = Data.get("languageSeted");
            if (!hasLangData) {
                Data.set("languageSeted", true);
                Localization.setLang(Localization.LANG_RU);
            }

            APP._discordEnabled = false;
            APP._twitterEnabled = false;

            $("#" + APP._mainId).height("800px");
            //$("body").css({"background-color": "#ffffff"});
            TRACKER.init(APP._platform, APP.getSocialId());

            window.vkAsyncInit = function () {
                window.vkAsyncInit = null;
                VK.init(function () {
                    SocialBar.init($("#social_bar"));
                    SocialBar._onFriendsGameInfoGet = APP.onFriendsGameInfoGeted;
                    SocialBar.requestFriendsHandler = APP.requestFriendsInfo;
                    SocialBar.onSlotAction = APP.onSocialBarSlotAction;

                    APP.getApplicationFriends(SocialBar.setFriends);
                    APP.onPlayClick();
                });

                VK.addCallback('onOrderSuccess', function (order_id) {
                    APP.onPayWindowClosed();
                });
                VK.addCallback('onOrderFail', function (errorCode) {
                    APP.onPayWindowClosed();
                });
                VK.addCallback('onOrderCancel', function () {
                    APP.onPayWindowClosed();
                });
                VK.addCallback('onSubscriptionSuccess', function (subscription_id) {
                    //APP.onPayWindowClosed(); onSubscriptionSuccess NEVER DISPATCHED
                });
                VK.addCallback('onSubscriptionFail', function (errorCode) {
                    //APP.onPayWindowClosed(); onSubscriptionFail NEVER DISPATCHED
                });
                VK.addCallback('onSubscriptionCancel', function () {
                    //APP.onPayWindowClosed(); onSubscriptionCancel NEVER DISPATCHED
                });
            };

            APP.embedClient("unityContent");
            APP.embedScript("//vk.ru/js/api/xd_connection.js?2", 'vk-sdk');
            var interval = setInterval(function () {
                if (window.VK) {
                    clearInterval(interval);
                    window.vkAsyncInit();
                }
            }, 200);

            APP.showScreen(APP.SCREEN_PRELOADER);
        },
        onSocialBarSlotAction: function (pAction, pData) {
            switch (pAction) {
                case SocialBar.ACTION_INVITE_FRIEND:
                    APP.inviteFriend(pData);
                    break;
                case SocialBar.ACTION_INVITE_FRIENDS:
                    APP.inviteFriends();
                    break;
                case SocialBar.ACTION_PLAY_WITH_FRIEND:
                    APP.playWithFriend(pData);
                    break;
                case SocialBar.ACTION_SHOW_FRIEND:
                    APP.showFriend(pData);
                    break;
            }
        },
        onScreenChanged: function () {
            APP.requestFriendsInfo(window.SocialBar && SocialBar._requestedFriends);
        },
        requestFriendsInfo: function (friends) {
            if (APP._screenType == APP.SCREEN_CLIENT && APP._isMetaGameAttached) {
                try {
                    return UnityBridge.call("requestFriendsInfo", {friends: friends});
                } catch (e) {

                }
            }
            return false;
        },
        onFriendsGameInfoGeted: function () {
            APP.updateVisibilities();
        },
        purchase: function (pPurchaseName) {
            var params = {
                type: "item",
                item: pPurchaseName
            };
            VK.callMethod("showOrderBox", params);
            APP.onPayWindowOpened();
            if (APP.isFullScreen()) {
                APP.cancelFullScreen();
            }
        },
        subscription: function (pAction, pSubscriptionId, pItemId) {
            var params = {item: "prem"};
            if (pSubscriptionId > 0) {
                params["subscription_id"] = pSubscriptionId;
            }
            VK.callMethod("showSubscriptionBox", pAction, params);
            APP.onPayWindowOpened();
            if (APP.isFullScreen()) {
                APP.cancelFullScreen();
            }
        },
        share: function (pType, pUrl, pImageUrl, pTitle, pMessage) {
            VK.api("wall.post", {
                "message": pMessage,
                "attachments": pImageUrl + "," + pUrl
                //  "test_mode": 1 //TODO REMOVE IT ON RELEASE
            }, APP.shareResponse);
            if (APP.isFullScreen()) {
                APP.cancelFullScreen();
            }
        },
        shareResponse: function (data) {
            UnityBridge.call("shareResponse", !("error" in data));
        },
        inviteFriends: function () {
            VK.callMethod("showInviteBox");
            if (APP.isFullScreen()) {
                APP.cancelFullScreen();
            }
        },
        getApplicationFriends: function (pHandler) {
            VK.api("friends.getAppUsers", {/*test_mode: 1*/ /*TODO REMOVE IT ON RELEASE*!/*/}, getAppUsersResponce);

            function getAppUsersResponce(pData) {
                if (!("response" in pData)) {
                    pHandler(null);
                    return;
                }
                var ids = pData.response;

                console.log(ids)
                VK.api("users.get", {
                    user_ids: ids.join(","),
                    fields: "nickname,photo_100",
                    //"test_mode": 1 //TODO REMOVE IT ON RELEASE
                }, getResponce);
            }

            function getResponce(pData) {
                var result = null;
                if ("response" in pData) {
                    var items = pData.response;
                    console.log(items)
                    if (items) {
                        result = [];
                        for (var i = 0, l = items.length; i < l; i++) {
                            var item = items[i];
                            console.log(item.id, urlParams.viewer_id)
                            /*if (item.uid == urlParams.viewer_id) { //TODO WHY I IN ITEMS? (mb test=1)
                             continue;
                             }*/
                            var user = {
                                id: item.id,
                                first_name: item.first_name,
                                last_name: item.last_name,
                                nickname: item.nickname,
                                photo_url: item.photo_100
                            }
                            result.push(user);
                        }
                    }
                }
                pHandler(result);
            }
        },
        onFullScreenChanged: function () {
            if (APP.isFullScreen()) {
                $("#" + APP._mainId).height("100%");
                $("#" + APP._mainId).css({position: "fixed"});
            } else {
                $("#" + APP._mainId).height(800 + "px");
                $("#" + APP._mainId).css({position: ""});
            }
            APP.updateVisibilities();
        },
        updateVisibilities: function () {
            if (APP._isMetaGameAttached) {
                if (!APP._isMetagameFriendsGot) {
                    APP._isMetagameFriendsGot = true;
                    APP.requestFriendsInfo(SocialBar._requestedFriends);
                }

                $("#button_feedback").show();
                if (APP._discordEnabled) {
                    $("#button_discord").show();
                }
            } else {
                $("#button_feedback").hide();
                $("#button_discord").hide();
            }
            SocialBar.show(!APP.isFullScreen() && APP._isMetaGameAttached && SocialBar._friendsGameInfoGeted);
            APP.updateBannerVisibility();
            APP.updateFrameSize();
        },
        updateFrameSize: function () {
            var size = 800;
            if (APP._isBannerShowed) {
                size += 125;
            }
            if (SocialBar._isShown) {
                size += 108;
            }
            VK.callMethod("resizeWindow", 1000, size);
        },
        updateBannerVisibility: function () {
            try {
                if (!window.ADS_BANNER) return;

                var bannerId = ADS_BANNER.getStaticBannerId();
                var needBanner = !APP._hasVip && !APP.isFullScreen();
                if (bannerId) {
                    if (needBanner) {
                        if (!ADS_BANNER.isBannerInited(bannerId)) {
                            ADS_BANNER.showById(bannerId);
                        }
                    } else {
                        ADS_BANNER.removeById(bannerId);
                    }
                    APP._isBannerShowed = needBanner && ADS.isBannersEnabled;
                    APP.updateFrameSize();
                }
            } catch (e) {
                console.log(e);
            }
        },
        setAdsData: function (pPlayerAccountId, hasVip) {
            Data.set("playerAccountId", pPlayerAccountId);
            APP._hasVip = hasVip;
            APP.updateBannerVisibility();
        },
        adsInit: function (pCountry, pPlayerAccountId, hasVip) {
            APP._hasVip = hasVip;
            try {
                ADS.init("Russia", urlParams.viewer_id);
                ADS.handler = APP.onAdsStatus;
            } catch (e) {
                console.log(e);
            }
        },
        onVipChanged: function (hasVip) {
            APP._hasVip = hasVip;
            APP.updateBannerVisibility();
        },
        initBanner: function () {
            var bannerType = ADS_BANNER.getSelectedBannerId();
            if (bannerType && !APP._hasVip && !APP.isFullScreen() && ADS_BANNER.isBannerInited(bannerType) && APP._bannerAggregatorInited) {
                ADS_BANNER.show(bannerType);
            }
        },
        getSocialId: function () {
            return "vk" + urlParams.viewer_id;
        },
        onAggregatorInited: function (type, aggregator) {
            APP._bannerAggregatorInited = true;
            APP.updateBannerVisibility();
        },
        onPlayClick: function () {
            TRACKER.track("playButton", {category: "game"});
            APP.startGame(null, {
                type: APP.LOGIN_TYPE_VK_APP,
                platform: APP._platform,
                userId: urlParams.viewer_id,
                authKey: urlParams.auth_key,
                token: urlParams.access_token,
                refLink: APP.getRefLinkData(),
                socialId: APP.getSocialId()
            });
        }
    });
    APP.init($);
})(window, jQuery);