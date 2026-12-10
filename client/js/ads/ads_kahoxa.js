(function () {
    var aggregator = {
        scriptEmbedded: false,
        init: function (data) {
            window.uidWeb = urlParams.viewer_id;
            window.kahoxaClosedShow = function () {
                ADS.onAdsStatus(ADS.STATUS_CLOSE);
            };

            var mediaString = '<div id="mediaFrame" style="display:none;"></div>';
            var $media = $(mediaString);
            $("#adsContainer").append($media);
        },
        showVideo: function (type) {


        },
        buildBannerCode: function (pType, p$Div) {
            if (!ADS_BANNER.isBannerInited(pType)) {
                return '<div id="mediaFrameRS" style="display:none;"></div>';
            }
            return null;
        },
        onBannerShow: function (pType, p$Div) {
            if(!aggregator.scriptEmbedded) {
                ADS.embedScript("//m1.kahoxa.ru/lib.js", 'kahoxascript');
                aggregator.scriptEmbedded = true;
            }
        },

        showBanner: function (pType, p$Div) {
            if (!p$Div.hasChildNodes()) {
                var bannerString = '<div id="mediaFrameRS" style="display:none;"></div>';
                var $banner = $(bannerString);
                p$Div.append($banner);

            }
        },
        enableCookie: function (isEnabled) {
        }
    };
    ADS.initAggregator(ADS.TYPE_KAHOXA, aggregator);
})();