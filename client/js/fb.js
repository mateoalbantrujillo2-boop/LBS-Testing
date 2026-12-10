(function (window, $) {
    var APP = $.extend(true, window.APP, {
        _platform: "fb",
        hasPurchases: true,
        _userId: null,
        _accessToken: null,
        _isMetagameFriendsGot: false,

        onInit: function () {
            APP._discordEnabled = false;
            APP._twitterEnabled = false;

            window.fbAsyncInit = function () {
                FB.init({
                    appId: CONFIG.fbClientId,
                    xfbml: true,
                    version: 'v5.0'
                });

                FB.getLoginStatus(function (response) {
                    if (response.status === 'connected') {
                        APP.checkForPermissions(function (hasFriendPersmissions) {
                            if (hasFriendPersmissions) {
                                APP._userId = response.authResponse.userID;
                                APP._accessToken = response.authResponse.accessToken;
                                start();
                            } else {
                                fbLogin();
                            }
                        }, false);
                    } else {
                        fbLogin();
                    }
                });
            };

            function fbLogin() {
                FB.login(function (response) {
                    if (response.authResponse) {
                        APP._userId = response.authResponse.userID;
                        APP._accessToken = response.authResponse.accessToken;
                        start();
                    } else {
                        console.log('Need authentification');
                    }
                }, {
                    scope: 'user_friends',
                    auth_type: 'rerequest'
                });
            }


            function start() {
                TRACKER.init(APP._platform, APP.getSocialId());

                SocialBar._onFriendsGameInfoGet = APP.onFriendsGameInfoGeted;
                SocialBar.requestFriendsHandler = APP.requestFriendsInfo;
                SocialBar.onSlotAction = APP.onSocialBarSlotAction;
                SocialBar.init($("#social_bar"));

                APP.getApplicationFriends(SocialBar.setFriends);
                APP.onPlayClick();
            }

            APP.embedClient("unityContent");
            APP.embedScript("//connect.facebook.net/en_US/sdk.js", 'facebook-jssdk');
        },
        onFullScreenChanged: function () {
            APP.updateVisibilities();
        },
        onFriendsGameInfoGeted: function () {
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
                if (APP._twitterEnabled) {
                    $("#button_twitter").show();
                }
            } else {
                $("#button_feedback").hide();
                $("#button_discord").hide();
                $("#button_twitter").hide();
            }
            var isSocialBarVisible = !APP.isFullScreen() && APP._isMetaGameAttached && SocialBar._friendsGameInfoGeted;
            SocialBar.show(isSocialBarVisible);
            if (isSocialBarVisible) {
                $("#screen-client").css({"height": "calc(100% - 108px)"});
            } else {
                $("#screen-client").css({"height": "100%"});
            }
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
        inviteFriends: function () {
            FB.ui({
                method: 'apprequests',
                message: 'Invite friends'
            }, function (response) {
                console.log(response);
            });
        },
        onScreenChanged: function () {
            APP.requestFriendsInfo(SocialBar._requestedFriends);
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
        checkForPermissions: function (callback, askForStatus) {
            FB.api('/me/permissions/user_friends', function (response) {
                    var hasFriendPermission;
                    var arr = response.data;
                    if (arr && arr.length > 0) {
                        if (askForStatus) {
                            hasFriendPermission = arr[0].status == "granted";
                        } else {
                            hasFriendPermission = true;
                        }
                    } else {
                        hasFriendPermission = false;
                    }
                    callback(hasFriendPermission);
                }
            );
        },
        purchase: function (pPaymentId) {
            var url = window.location.href;
            url = url.substring(0, url.lastIndexOf("/"));
            FB.ui(
                {
                    method: 'pay',
                    action: 'purchaseitem',
                    product: url + "/og/" + pPaymentId + ".html"
                },
                function (response) {
                    APP.onPayWindowClosed();
                }
            );
            if (APP.isFullScreen()) {
                APP.cancelFullScreen();
            }
            APP.onPayWindowOpened();
        },
        subscription: function (pAction, pSubscriptionId, pItemId) {
            var url = window.location.href;
            url = url.substring(0, url.lastIndexOf("/"));

            var action;
            var data = {method: 'pay'};
            switch (pAction) {
                case "create":
                    data["action"] = "create_subscription";
                    data["product"] = url + "/og/" + pItemId + ".html"
                    break;
                case "change":
                    data["action"] = "change_subscription";
                    data["subscription_id"] = pSubscriptionId;
                    data["product"] = url + "/og/" + pItemId + ".html"
                    break;
                case "edit":
                    data["action"] = "modify_subscription";
                    data["subscription_id"] = pSubscriptionId;
                    break;
                case "resume":
                    data["action"] = "reactivate_subscription";
                    data["subscription_id"] = pSubscriptionId;
                    break;
                case "cancel":
                    data["action"] = "cancel_subscription";
                    data["subscription_id"] = pSubscriptionId;
                    break;
            }

            FB.ui(
                data,
                function (response) {
                    APP.onPayWindowClosed();
                }
            );
            if (APP.isFullScreen()) {
                APP.cancelFullScreen();
            }
            APP.onPayWindowOpened();
        },
        getApplicationFriends: function (pHandler) {
            FB.api("me/friends?fields=picture.type(large),name,first_name,last_name", function (responce) {
                if (responce) {
                    var friends = responce.data;
                    if (friends) {
                        var result = [];
                        for (var i = 0; i < friends.length; i++) {
                            var friend = friends[i];
                            var user = {
                                id: friend.id,
                                first_name: friend.first_name,
                                last_name: friend.last_name,
                                nickname: friend.name,
                                photo_url: friend.picture.data.url
                            };
                            result.push(user);
                        }
                        pHandler(result);
                        return;
                    }
                }
                pHandler(null);
            });
        },
        share: function (pType, pUrl, pImageUrl, pTitle, pMessage) {
            APP.reqPublishPermission(function () {
                FB.ui({
                    method: 'feed',
                    display: 'async',
                    name: pTitle,
                    description: pMessage,
                    caption: pMessage,
                    picture: pImageUrl,
                    link: pUrl,
                    app_id: "1399887820132237"
                }, function (response) {
                    APP.shareResponse(response);
                });
            });
        },
        getSocialId: function () {
            return "fb" + FB.getUserID();
        },
        shareResponse: function (data) {
            UnityBridge.call("shareResponse", "post_id" in data);
        },
        reqPublishPermission: function (callback) {
            FB.login(function (response) {
                callback();
            }, {scope: 'publish_actions', auth_type: 'rerequest'});
        },
        onPlayClick: function () {
            TRACKER.track("playButton", {category: "game"});

            APP.startGame(null, {
                type: APP.LOGIN_TYPE_FB_APP,
                platform: APP._platform,
                fbUserId: APP._userId,
                token: APP._accessToken,
                refLink: APP.getRefLinkData(),
                socialId: APP.getSocialId()
            });
        },
        updateBannerVisibility: function () {
            try {
                if (!window.ADS_BANNER) return;
                var ids = ADS_BANNER.getStaticBannerIds();
                var isClientScreen = APP._screenType == APP.SCREEN_CLIENT;
                for (var i = 0; i < ids.length; i++) {
                    var bannerId = ids[i];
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