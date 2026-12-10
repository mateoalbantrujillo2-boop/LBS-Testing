
(function () {
    var aggregator = {
        videoBattleUrl: null,
        banners: { },

        init: function (data) {
            aggregator.videoBattleUrl = data.videoBattleUrl;
            this.banners[BANNER_GAME_RESULT_728x90] = "adcash_banner_iframe";

            ADS.embedScript("//imasdk.googleapis.com/js/sdkloader/ima3.js", "ima3");
            ADS.embedScript("js/ads/player_default.js", "imaplayerdef");
        },
        showVideo: function (type) {
            if (typeof google == "undefined" || !google || typeof google.ima == "undefined" || !google.ima) {
                ADS.onAdsStatus(ADS.STATUS_BLOCKED);
                return;
            }
            if (!aggregator.player) {
                aggregator.player = new showAds(document.getElementById("viper"), document.getElementById("adsContainer"));
            }
            try {
                var url;
                switch (type) {
                    case ADS.VIDEO_TYPE_REWARDED:

                        break;
                    case  ADS.VIDEO_TYPE_INTERSTITIAL:
                        url = aggregator.videoBattleUrl;
                        break;
                }
                aggregator.player.requestAds(url, ADS.onAdsStatus)
            } catch (e) {
                ADS.onAdsStatus(ADS.STATUS_EXCEPTION, {name: e.name, message: e.message, stack: e.stack});
            }
        },
        buildBannerCode: function (pType, p$Div) {
            var id = aggregator.banners[pType];
            if (id) {
                return '<iframe src="banners/' + id + '.html" style="width: ' + p$Div.width() + 'px; height: ' + p$Div.height() + 'px;" frameborder="0" scrolling="no" id="' + id + '"></iframe>';
            }
            return null;
        },

        onBannerShow: function (pType, p$Div) {
        },

        enableCookie: function (isEnabled) {
        }
    }
    ADS.initAggregator(ADS.TYPE_ADCASH, aggregator);
})();



