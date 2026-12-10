(function () {
    var aggregator = {
        init: function (data) {

        },
        showVideo: function (type) {

        },

        buildBannerCode: function (pType, p$Div) {
            if (!ADS_BANNER.isBannerInited(pType)) {
                var bdata = ADS_BANNER.getBannerData(pType);
                var data = bdata.data;
                var id = data.id;
                return '<iframe src="banners/yandex_banner_vk_iframe.html?' + "id=" + id +
                    '" style="width: ' + p$Div.width() + 'px; height: ' + p$Div.height() + 'px;" ' +
                    'frameborder="0" scrolling="no" id="' + id + '"></iframe>';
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
        },

        enableCookie: function (isEnabled) {
        }
    };
    ADS.initAggregator(ADS.TYPE_YANDEX_VK, aggregator);
})();



