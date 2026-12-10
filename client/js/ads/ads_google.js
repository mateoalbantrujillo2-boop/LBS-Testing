(function () {
    var aggregator = {
        videoBattleUrl: null,
        videoRewardUrl: null,
        init: function (data) {
            aggregator.videoBattleUrl = data.videoBattleUrl;
            aggregator.videoRewardUrl = data.videoRewardUrl;
            ADS.embedScript("//imasdk.googleapis.com/js/sdkloader/ima3.js", "ima3");
            ADS.embedScript("js/ads/player_default.js", "imaplayerdef");
        },
        showVideo: function (type) {
            if (typeof google == "undefined" || !google || typeof google.ima == "undefined" || !google.ima) {
                aggregator.onAdsStatus(ADS.STATUS_BLOCKED);
                return;
            }
            $("#adsBackground").show();
            if (!aggregator.player) {
                aggregator.player = new showAds(document.getElementById("main"), document.getElementById("adsContainer"));
            }
            try {
                var url;
                switch (type) {
                    case ADS.VIDEO_TYPE_REWARDED:
                        url = aggregator.videoRewardUrl;
                        break;
                    case  ADS.VIDEO_TYPE_INTERSTITIAL:
                        url = aggregator.videoBattleUrl;
                        break;
                }
                aggregator.player.requestAds(url, aggregator.onAdsStatus);
            } catch (e) {
                aggregator.onAdsStatus(ADS.STATUS_EXCEPTION, {name: e.name, message: e.message, stack: e.stack});
            }
        },
        onAdsStatus: function (status, data) {
            switch (status) {
                case ADS.STATUS_NO_ADS:
                case ADS.STATUS_BLOCKED:
                case ADS.STATUS_COMPLETE:
                case ADS.STATUS_SKIPPED:
                case ADS.STATUS_CLOSE:
                case ADS.STATUS_EXCEPTION:
                case ADS.STATUS_WINDOW_EXCEPTION:
                case ADS.STATUS_ERROR:
                case ADS.STATUS_TIMEOUT:
                    $("#adsBackground").hide();
                    break;
                case ADS.STATUS_CLICK:
                case ADS.STATUS_PAUSED:
                case ADS.STATUS_CONTENT_PAUSE_REQUESTED:
                case ADS.STATUS_CONTENT_RESUME_REQUESTED:
                case ADS.STATUS_RESUMED:
                case ADS.STATUS_FIRST_QUARTILE:
                case ADS.STATUS_MIDPOINT:
                case ADS.STATUS_THIRD_QUARTILE:
                case ADS.STATUS_LOADED:
                    break;
            }

            ADS.onAdsStatus(status, data);
        },
        banners: {},
        buildBannerCode: function (pType, p$Div) {

        },
        onBannerShow: function (pType, p$Div) {

        },
    }
    ADS.initAggregator(ADS.TYPE_GOOGLE, aggregator);
})();



