(function () {
    var aggregator = {
        banners: {},
        init: function (data) {
            this.banners[STATIC.BANNER_START_160x600R] = "banner_start_160x600r";
            this.banners[STATIC.BANNER_START_300x600R] = "banner_start_300x600r";
            this.banners[STATIC.BANNER_START_300x600L] = "banner_start_300x600l";
            this.banners[STATIC.BANNER_START_160x600L] = "banner_start_160x600l";
            this.banners[STATIC.BANNER_GAME_RESULT_728x90] = "banner_game_result_728x90";
            this.banners[STATIC.BANNER_VIDEO_728x90] = "banner_video_728x90";

            ADS.embedScript("//imasdk.googleapis.com/js/sdkloader/ima3.js", "ima3");
            ADS.embedScript("js/ads/player_default.js", "imaplayerdef");
        },
        buildBannerCode: function (pType, p$Div) {
            var id = aggregator.banners[pType];
            if (id) {
                var data = ADS_BANNER.getBannerData(pType);
                return '<iframe src="banners/cpmstar_' + id + '.html" style="width: ' + data.width + 'px; height: ' + data.height + 'px;" frameborder="0" scrolling="no" id="' + id + '"></iframe>';
            }
            return null;
        },
        onBannerShow: function (pType, p$Div) {

        },
        onVideoStatus: function (status) {
            if (status == ADS.STATUS_CONTENT_RESUME_REQUESTED) {
                status = ADS.STATUS_COMPLETE;
            }
            switch (status) {
                case ADS.STATUS_CLICK:
                case ADS.STATUS_PAUSED:
                case ADS.STATUS_CONTENT_PAUSE_REQUESTED:
                case ADS.STATUS_RESUMED:
                case ADS.STATUS_FIRST_QUARTILE:
                case ADS.STATUS_MIDPOINT:
                case ADS.STATUS_THIRD_QUARTILE:
                case ADS.STATUS_LOADED:
                case ADS.STATUS_STARTED:
                    break;
                default:
                    $("#adsBackground").hide();
                    break;
            }
            ADS.onAdsStatus(status);
        },
        showVideo: function (type) {
            if (typeof google == "undefined" || !google || typeof google.ima == "undefined" || !google.ima) {
                ADS.onAdsStatus(ADS.STATUS_BLOCKED);
                return;
            }
            if (!aggregator.player) {
                aggregator.player = new showAds(document.getElementById("screen-client"), document.getElementById("adsContainer"));
            }
            try {
                $("#adsBackground").show();
                var url = "https://server.cpmstar.com/view.aspx?poolid=78108&vast=2&mp4=1&fv=0&pageurl=";
                aggregator.player.requestAds(url, aggregator.onVideoStatus);
            } catch (e) {
                ADS.onAdsStatus(ADS.STATUS_EXCEPTION, {name: e.name, message: e.message, stack: e.stack});
            }
        },

        enableCookie: function (isEnabled) {
        }
    };
    ADS.initAggregator(ADS.TYPE_CPMSTAR, aggregator);
})();


