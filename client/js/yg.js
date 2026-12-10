(function (window, $) {
    var APP = $.extend(true, window.APP, {
        _platform: "yg",
        _trackPlatform: "yandex",
        hasPurchases: true,
        banner: null,
        _hasVip: false,
        _bannerAggregatorInited: false,
        _isBannerShowed: false,
        _isMetagameFriendsGot: false,
        _mainId: "screen-client",
        _player: null,
        _fullscreenStatus: false,
        _payments: null,
        onInit: function () {
            document.addEventListener('contextmenu', function(e) {
                e.preventDefault();
            });
            window.addEventListener('selectstart', function(e) {
                e.preventDefault();
            });
            
            APP._discordEnabled = false;
            APP._twitterEnabled = false;

            TRACKER.init(APP._trackPlatform, APP.getSocialId());

            window.ygAsyncInit = async () => {
                APP._player = await ysdk.getPlayer({signed: true});
                if (!APP._player) {
                    console.log("Failed to get ysdk.getPlayer()")
                    return
                }

                ysdk.on(ysdk.EVENTS.ACCOUNT_SELECTION_DIALOG_CLOSED, async () => {
                    var oldUid = APP._player.getUniqueID();
                    var player = await ysdk.getPlayer();
                    var newUid = player.getUniqueID();
                    if (oldUid != newUid) {
                        APP.reload();
                    }
                });

                ysdk.getPayments({signed: true}).then(payments => {
                    APP._payments = payments;
                }).catch(err => {
                    console.log(err)
                });

                APP.onPlayClick();
            };

            APP.embedScript("https://sdk.games.s3.yandex.net/sdk.js", 'yg-sdk', function () {
                YaGames.init().then(ysdk => {
                    console.log('Yandex SDK initialized');
                    window.ysdk = ysdk;
                    window.ygAsyncInit();

                    var yandexLang = ysdk.environment.i18n.lang;
                    if (Localization.LANGS.indexOf(yandexLang) >= 0) {
                        Localization.setLang(yandexLang);
                    } else {
                        Localization.setLang(Localization.getDefaultLanguage());
                    }

                    Data.set("muteInBackground", true);

                    APP.embedClient("unityContent");
                });
            });

            if (window.advices) {
                advices.restart();
                advices.stopAdvices();
            }

            APP.showScreen(APP.SCREEN_PRELOADER);
        },
        onSocialBarSlotAction: function (pAction, pData) {
        },
        onScreenChanged: function () {
        },
        requestFriendsInfo: function (friends) {
            return false;
        },
        onFriendsGameInfoGeted: function () {
            APP.updateVisibilities();
        },
        getCatalogPurchases: function () {
            if (!APP._payments) {
                return;
            }
            APP._payments.getCatalog().then(purchases => {
                UnityBridge.call("onGetCatalogComplete", purchases);
            }).catch(err => {
                console.log(err);
                UnityBridge.call("onGetCatalogComplete", null);
            });
        },
        _ygReadySet: false,
        metagameAttached: function (pIsAttached) {
            if (pIsAttached && window.ysdk && !APP._ygReadySet) {
                APP._ygReadySet = true;
                ysdk.features.LoadingAPI.ready();
            }

            APP._isMetaGameAttached = pIsAttached;
            APP.updateVisibilities();
        },
        arenaAttached: function (isAttached) {
            if (isAttached && window.ysdk && !APP._ygReadySet) {
                APP._ygReadySet = true;
                ysdk.features.LoadingAPI.ready();
            }

            var privacyButton = $(".qc-cmp-persistent-link");
            if (isAttached) {
                privacyButton.hide();
            } else {
                privacyButton.show();
            }
        },
        getPurchases: function () {
            if (!APP._payments) {
                return;
            }
            APP._payments.getPurchases().then(purchases => {
                var purchasesData = {
                    signature: purchases.signature,
                    purchases: []
                };
                for (var i = 0; i < purchases.length; i++) {
                    var purchase = purchases[i];
                    purchasesData.purchases[i] = {
                        purchaseData: {
                            productID: purchase.purchaseData.productID,
                            purchaseToken: purchase.purchaseData.purchaseToken
                        }
                    };
                }

                UnityBridge.call("onGetPurchasesComplete", purchasesData);
            }).catch(err => {
                console.log(err);
                UnityBridge.call("onGetPurchasesComplete", null);
            });
        },
        purchase: function (pItemId) {
            if (!APP._payments) {
                UnityBridge.call("onPurchaseComplete", null);
                return;
            }

        /*    if (APP._player.isAuthorized() === false) {
                ysdk.auth.openAuthDialog().then(() => {
                    ysdk.getPlayer({signed: true}).then(player => {
                        APP.reload();
                    }).catch(err => {
                        UnityBridge.call("onPurchaseComplete", null);
                    });
                }).catch(() => {
                    UnityBridge.call("onPurchaseComplete", null);
                });

                return;
            }*/

            APP._payments.purchase({id: pItemId}).then(purchase => {
                var purchaseData = {
                    purchaseData: {
                        productID: purchase.purchaseData.productID,
                        purchaseToken: purchase.purchaseData.purchaseToken
                    },
                    signature: purchase.signature
                };
                console.log(purchaseData)
                UnityBridge.call("onPurchaseComplete", purchaseData);
            }).catch(err => {
                console.log(err);
                UnityBridge.call("onPurchaseComplete", null);
            });
        },
        consumePurchase: function (pItemId, token) {
            if (!APP._payments) {
                return;
            }
            APP._payments.consumePurchase(token).then(result => {
                UnityBridge.call("onConsumePurchaseComplete", pItemId);
            }).catch(err => {
                console.log(err);
                UnityBridge.call("onConsumePurchaseComplete", null);
            });
        },
        subscription: function (pAction, pSubscriptionId, pItemId) {
            if (!APP._payments) {
                return;
            }
        },
        share: function (pType, pUrl, pImageUrl, pTitle, pMessage) {
        },
        shareResponse: function (data) {
            UnityBridge.call("shareResponse", !("error" in data));
        },
        inviteFriends: function () {
        },
        getApplicationFriends: function (pHandler) {
        },
        buildBannerCode: function (pType, p$Div) {
            var id = aggregator.banners[pType];
            if (id) {
                return '<div style="position: relative;" id="' + id + '">' + '</div>';
            }
            return null;
        },
        onBannerShow: function (pType, p$Div) {
        },
        updateBannerVisibility: function () {
            if (!window.ysdk || !window.ysdk.adv) {
                return;
            }

            ysdk.adv.getBannerAdvStatus().then(({stickyAdvIsShowing, reason}) => {
                if (stickyAdvIsShowing) {
                    if (APP._hasVip) {
                        ysdk.adv.hideBannerAdv();
                    }
                } else if (reason) {
                    console.log(reason)
                } else {
                    if (!APP._hasVip) {
                        ysdk.adv.showBannerAdv()
                    }
                }
            })
        },
        setAdsData: function (pPlayerAccountId, hasVip) {
            Data.set("playerAccountId", pPlayerAccountId);
            APP._hasVip = hasVip;
            APP.updateBannerVisibility();
        },
        onVipChanged: function (hasVip) {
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
        /*initBanner: function () {
            var bannerType = ADS_BANNER.getSelectedBannerId();
            if (bannerType && !APP._hasVip && !APP.isFullScreen() && ADS_BANNER.isBannerInited(bannerType) && APP._bannerAggregatorInited) {
                ADS_BANNER.show(bannerType);
            }
        },*/
        getSocialId: function () {
            var id = Data.get("unique_user_id");
            if (!id) {
                id = Math.floor(Math.random() * 99999999) + "." + new Date().getTime();
                Data.set("unique_user_id", id);
            }
            return "yg" + id;
            //return "yg" + urlParams.viewer_id;
        },
        onAggregatorInited: function (type, aggregator) {
            APP._bannerAggregatorInited = true;
            APP.updateBannerVisibility();
        },
        onClientReady: function () {
            console.log("Client ready")
            APP._clientReady = true;
            if (APP._startGameData) {
                APP.showScreen(APP.SCREEN_CLIENT);
            }
        },
        launchFullScreen: function () {
            ysdk.screen.fullscreen.request();
        },
        cancelFullScreen: function () {
            ysdk.screen.fullscreen.exit();
        },
        initFullScreenEvents: function () {
            APP._fullscreenStatus = APP.isFullScreen();
            setInterval(() => {
                if (APP._fullscreenStatus !== APP.isFullScreen()) {
                    APP._fullscreenStatus = APP.isFullScreen();
                    APP.onFullScreenChangedIternal();
                }
            }, 1000);
        },
        isFullScreen: function () {
            return window.ysdk && ysdk.screen.fullscreen.status == "on";
        },
        onPlayClick: function () {
            TRACKER.track("playButton", {category: "game"});
            APP.startGame(null, {
                type: APP.LOGIN_TYPE_YG_APP,
                platform: APP._platform,
                userId: APP._player.getUniqueID(),
                token: APP._player.signature,
                refLink: APP.getRefLinkData(),
                socialId: APP.getSocialId()
            });
        }
    });
    APP.init($);
})(window, jQuery);