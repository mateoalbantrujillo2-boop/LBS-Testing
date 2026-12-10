(function () {
    var aggregator = {
        bannerData: null,
        init: function (data) {
            ADS.embedScript("https://ad.mail.ru/static/admanhtml/rbadman-html5.min.js", 'vk-mail-sdk');
            ADS.embedScript("https://vk.ru/js/api/adman_init.js", 'vk-adman-sdk');
            ADS.embedScript("https://js.appscentrum.com/scr/preroll.js", 'vk-appscentrum-sdk');
        },
        initRewardedVideo: function () {
            var user_id = urlParams.viewer_id;
            var app_id = urlParams.api_id;

            admanInit(
                {
                    user_id: user_id,
                    app_id: app_id,
                    type: 'rewarded',
                    params: {}
                },
                onAdsRewardedReady,
                onNoAds
            );

            function onAdsRewardedReady(adman) {
                adman.start('preroll');
                adman.onStarted(function () {
                    admanStat(app_id, user_id);
                    ADS.onAdsStatus(ADS.STATUS_STARTED);
                });
                adman.onCompleted(function () {
                    ADS.onAdsStatus(ADS.STATUS_COMPLETE);
                });
                adman.onSkipped(function () {
                    ADS.onAdsStatus(ADS.STATUS_SKIPPED);
                });
                adman.onClicked(function () {
                    ADS.onAdsStatus(ADS.STATUS_CLICK);
                });
            };

            function onNoAds() {
                ADS.onAdsStatus(ADS.STATUS_NO_ADS);
            };
        },
        initPrerollVideo: function () {
            var user_id = urlParams.viewer_id;
            var app_id = urlParams.api_id;

            admanInit(
                {
                    user_id: user_id,
                    app_id: app_id,
                    type: 'preloader',
                    params: {}
                },
                onAdsReady,
                onNoAds
            );

            function onAdsReady(adman) {
                adman.start('preroll');
                adman.onStarted(function () {
                    admanStat(app_id, user_id);
                    ADS.onAdsStatus(ADS.STATUS_STARTED);
                });
                adman.onCompleted(function () {
                    ADS.onAdsStatus(ADS.STATUS_COMPLETE);
                });
                adman.onSkipped(function () {
                    ADS.onAdsStatus(ADS.STATUS_SKIPPED);
                });
                adman.onClicked(function () {
                    ADS.onAdsStatus(ADS.STATUS_CLICK);
                });
            };

            function onNoAds() {
                ADS.onAdsStatus(ADS.STATUS_NO_ADS);
            };
        },
        showVideo: function (type) {
            switch (type) {
                case ADS.VIDEO_TYPE_REWARDED:
                    aggregator.initRewardedVideo();
                    /*
                     if (aggregator.rewarded_player) {
                     aggregator.rewarded_player.start('preroll');
                     } else {
                     ADS.onAdsStatus(ADS.STATUS_BLOCKED);
                     }*/
                    break;
                case  ADS.VIDEO_TYPE_INTERSTITIAL:
                    aggregator.initPrerollVideo();
                    /*if (aggregator.player) {
                     aggregator.player.start('preroll');
                     } else {
                     ADS.onAdsStatus(ADS.STATUS_BLOCKED);
                     }*/
                    break;
            }
        },
        buildBannerCode: function (pType, p$Div) {
            if (!ADS_BANNER.isBannerInited(pType)) {
                var bdata = ADS_BANNER.getBannerData(pType);
                var data = bdata.data;
                var id = data.id;
                return '<div style="display: inline-block;" id="vk_ads_' + id + '"></div>';
            }
            return null;
        },
        onBannerShow: function (pType, p$Div) {
            var bdata = ADS_BANNER.getBannerData(pType);
            var data = bdata.data;
            var id = data.id;
            p$Div.width("100%");
            p$Div.height(bdata.height);
            p$Div.css({"background-color": "#ffffff"});

            setTimeout(function () {
                var adsParams = {"ad_unit_id": id, "ad_unit_hash": data.ad_unit_hash};
                VK.Widgets.Ads('vk_ads_' + id, {}, adsParams);
            }, 0);
        },

        enableCookie: function (isEnabled) {
        }
    };
    ADS.initAggregator(ADS.TYPE_APPSCENTRUM, aggregator);
})();