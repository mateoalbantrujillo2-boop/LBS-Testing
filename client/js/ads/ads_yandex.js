(function () {
    var aggregator = {
        init: function (data) {

        },
        showVideo: function (type) {

        },
        banners: {
            "advertisement_banner": "yandex_banner_iframe"
        },

        buildBannerCode: function (pType, p$Div) {
            var id = aggregator.banners[pType];
            if (id) {
                return '<iframe src="' + id + '.html" style="width: ' +
                    p$Div.width() + 'px; height: ' + p$Div.height() +
                    'px;" frameborder="0" scrolling="no" id="' + id + '"></iframe>';
            }
            return null;

        },
        onBannerShow: function (pType, p$Div) { },

        enableCookie: function (isEnabled) {
        },
        buildDivCode: function (id, p$Div) {
            return '<iframe src="banners/' + id + '.html" style="width: ' +
                p$Div.width() + 'px; height: ' + p$Div.height() +
                'px;" frameborder="0" scrolling="no" id="' + id + '"></iframe>';

        }

    };
    ADS.initAggregator(ADS.TYPE_YANDEX, aggregator);
})();



