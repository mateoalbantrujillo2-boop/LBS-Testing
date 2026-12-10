(function () {
    var aggregator = {
        banners: {},
        _playVideoTimeout: 0,

        init: function (data) {
            this.banners[STATIC.BANNER_GAME_RESULT_728x90] = "littlebigsnake-com_728x90";
            this.banners[STATIC.BANNER_GAME_RESULT_300x600] = "littlebigsnake-com_300x600_2";
            this.banners[STATIC.BANNER_GAME_RESULT_970x250] = "littlebigsnake-com_970x250";
            this.banners[STATIC.BANNER_START_728x90] = "littlebigsnake-com_728x90_2";
            this.banners[STATIC.BANNER_START_160x600R] = "littlebigsnake-com_160x600_2";
            this.banners[STATIC.BANNER_START_300x600R] = "littlebigsnake-com_300x600";
            this.banners[STATIC.BANNER_START_300x600L] = "littlebigsnake-com_300x600_2";
            this.banners[STATIC.BANNER_START_160x600L] = "littlebigsnake-com_160x600_3";
            this.banners[STATIC.BANNER_VIDEO_728x90] = "littlebigsnake-com_728x90_2";
            
            ADS.embedScript("//api.adinplay.com/libs/aiptag/pub/LBS/littlebigsnake.com/tag.min.js", "adinplayerjs");


            var containerString = '<div id="adinplay_video_container" class="ads_video_fullscreen_container">';
            containerString += '</div>';
            $("#adsContainer").append($(containerString));

            var aiptag = window.aiptag = window.aiptag || {};
            //aiptag.consented = false;
            aiptag.gdprShowConsentTool = true;
            aiptag.disableInterstitialAd = true;
            aiptag.cmd = aiptag.cmd || [];
            aiptag.cmd.player = aiptag.cmd.player || [];
            aiptag.cmd.display = aiptag.cmd.display || [];
            
            if (urlParams.utm_campaign) {
                Data.set("adinplay_utm_campaign", urlParams.utm_campaign);
            }
            var utm_campaign = Data.get("adinplay_utm_campaign");
            if (utm_campaign) {
                aiptag.subid = utm_campaign;
            }


            aiptag.cmp = {
                show: true,
                position: "centered",  //centered or bottom
                button: true,
                buttonText: "Privacy settings",
                buttonPosition: "bottom-left" //bottom-left, bottom-right, top-left, top-right
            };

            aiptag.cmd.player.push(function () {
                aggregator.player = new aipPlayer({
                    AD_WIDTH: 960,
                    AD_HEIGHT: 540,
                    AD_FULLSCREEN: false,
                    AD_CENTERPLAYER: true,
                    LOADING_TEXT: 'loading advertisement',
                    PREROLL_ELEM: function () {
                        return document.getElementById('adinplay_video_container');
                    },
                    AIP_STARTED: function (){
                        clearTimeout(aggregator._playVideoTimeout);
                    },
                    AIP_REWARDEDCOMPLETE: function (evt) {
                        clearTimeout(aggregator._playVideoTimeout);

                        switch (evt) {
                            case "granted":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_COMPLETE);
                                break;
                            case "failed":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_ERROR);
                                break;
                            case "empty":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_NO_ADS);
                                break;
                            case "closed":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_CLOSE);
                                break;
                            case "completed":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_COMPLETE);
                                break;
                            case "canceled":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_SKIPPED);
                                break;
                            default:
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_BLOCKED);
                                break;
                        }
                    },
                    AIP_COMPLETE: function (state) {
                        clearTimeout(aggregator._playVideoTimeout);

                        switch (state) {
                            case "video-ad-skipped":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_COMPLETE);
                                break;
                            case "video-ad-completed":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_COMPLETE);
                                break;
                            case "user-has-adblock":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_BLOCKED);
                                break;
                            case "video-ad-empty":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_NO_ADS);
                                break;
                            case "video-ad-error":
                            case "video-ad-timeout":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_ERROR);
                                break;
                            case "video-ad-close":
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_CLOSE);
                                break;
                            case "video-ad-clicked":
                            case "video-ad-removed":
                                break;
                        }
                        /*******************
                         ***** WARNING *****
                         *******************
                         Please do not remove the PREROLL_ELEM
                         from the page, it will be hidden automaticly.
                         If you do want to remove it use the AIP_REMOVE callback
                         */
                    },
                    AIP_REMOVE: function () {
                        clearTimeout(aggregator._playVideoTimeout);
                        //console.log("REMOVE")
                        // Here it's save to remove the PREROLL_ELEM from the page
                        // But it's not necessary
                    }
                });
            });
        },
        onVideoClosedWithStatus: function (status) {
            clearTimeout(aggregator._playVideoTimeout);
            $("#adsBackground").hide();
            ADS.onAdsStatus(status);
        },
        buildBannerCode: function (pType, p$Div) {
            var id = aggregator.banners[pType];
            if (id) {
                return '<div style="position: relative;" id="' + id + '">' + '</div>';
            }
            return null;
        },
        onBannerShow: function (pType, p$Div) {
            var id = aggregator.banners[pType];
            if (id) {
                aiptag.cmd.display.push(function () {
                    aipDisplayTag.display(id);
                });
            }
        },
        onVideoTimeout: function () {
            aggregator.onVideoClosedWithStatus(ADS.STATUS_ERROR);
        },
        showVideo: function (type) {
            if (aiptag.settings == null) {
                aggregator.onVideoClosedWithStatus(ADS.STATUS_BLOCKED);
                return;
            }
            switch (type) {
                case ADS.VIDEO_TYPE_REWARDED:
                /*aiptag.cmd.player.push(function () {
                    $("#adsBackground").show();
                    aggregator.player.startRewardedAd();
                });
                break;*/
                case ADS.VIDEO_TYPE_INTERSTITIAL:
                    aggregator._playVideoTimeout = setTimeout(aggregator.onVideoTimeout, 15000);
                    $("#adsBackground").show();
                    aiptag.cmd.player.push(function () {
                        aggregator.player.startPreRoll();
                    });
                    break;
            }
        },
        enableCookie: function (isEnabled) {
            aiptag.consented = isEnabled;
            aiptag.gdprConsent = isEnabled;
        }
    };
    ADS.initAggregator(ADS.TYPE_ADINPLAY, aggregator);
})();


