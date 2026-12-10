(function () {
    var aggregator = {
        BRID_DIV_NAME: "eg-video-player",
        banners: {},
        _playVideoTimeout: 0,
        init: function (data) {
            this.banners[STATIC.BANNER_START_160x600L] = "div-gpt-ad-lbs-1";
            this.banners[STATIC.BANNER_START_160x600R] = "div-gpt-ad-lbs-2";
            this.banners[STATIC.BANNER_START_300x600L] = "div-gpt-ad-lbs-5";
            this.banners[STATIC.BANNER_START_300x600R] = "div-gpt-ad-lbs-6";
            this.banners[STATIC.BANNER_GAME_RESULT_728x90] = "div-gpt-ad-lbs-3";
            this.banners[STATIC.BANNER_VIDEO_728x90] = "div-gpt-ad-lbs-4";

            window.egApsListener = aggregator.onVideoEvent;
            window.egAps.launchAds();
        },
        onVideoEvent: function (event) {
            console.log("onVideoEvent type:" + event.type + ", event: " + event.event);
            switch (event.event) {
                case "start":
                    clearTimeout(aggregator._playVideoTimeout);
                    break;
                case "skipped":
                    aggregator.onVideoFinish(ADS.STATUS_SKIPPED);
                    break;
                case "empty":
                    clearTimeout(aggregator._playVideoTimeout);
                    $("#videoContainer").hide();
                    $("#adsBackground").hide();
                    
                    //aggregator.onVideoFinish(ADS.STATUS_NO_ADS);
                    
                    if(!ADS.showVideoFallback()) {
                        aggregator.onVideoFinish(ADS.STATUS_NO_ADS);
                    }
                    break;
                case "finished":
                case "complete":
                    aggregator.onVideoFinish(ADS.STATUS_COMPLETE);
                    break
            }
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
                window.egAps.render([id]);
            }
        },
        showVideo: function (type) {
            var div = aggregator.BRID_DIV_NAME;
            var adsContainer = $("#adsContainer");

            if (adsContainer.find('#videoContainer').length == 0) {
                var containerString = '<div id="videoContainer">';
                containerString += '</div>';
                var element = $(containerString);
                element.css({
                    "width": "960px",
                    "height": "540px",
                    "border": "0",
                    "padding": "0",
                    "left": "50%",
                    "position": "fixed",
                    "top": "50%",
                    "transform": "translate(-50%, -50%)",
                    "display": "none"
                });
                $("#adsContainer").append(element);
            }

            var $videoContainer = $("#videoContainer");
            if ($videoContainer.find('#' + div).length == 0) {
                var containerString = '<div id="' + div + '">';
                containerString += '</div>';
                var element = $(containerString);
                $videoContainer.append(element);
            }

            aggregator._playVideoTimeout = setTimeout(aggregator.onVideoTimeout, 20000);
            $("#adsBackground").show();
            $("#videoContainer").show();

            var rewarded = type === ADS.VIDEO_TYPE_REWARDED;
            window.dataLayer.push({"event": (rewarded ? "lbsRewardedVideo" : "lbsVideo")});
        },
        onVideoTimeout: function () {
            clearTimeout(aggregator._playVideoTimeout);
            $("#videoContainer").hide();
            $("#adsBackground").hide();
            
            if(!ADS.showVideoFallback()) {
                aggregator.onVideoFinish(ADS.STATUS_ERROR);
            }
        },
        onVideoFinish: function (status) {
            clearTimeout(aggregator._playVideoTimeout);
            $("#videoContainer").hide();
            $("#adsBackground").hide();
            ADS.onAdsStatus(status);
        },
        enableCookie: function (isEnabled) {

        },
    };

    aggregator.initInterval = setInterval(() => {
        if (window.egAps && window.egAps.launchAds && aggregator.initInterval) {
            clearInterval(aggregator.initInterval);
            delete aggregator.initInterval;
            ADS.initAggregator(ADS.TYPE_ENTHUSIAST_GAMES, aggregator);
        }
    }, 30);

    <!-- EG Bootstrap -->
    !function (e) {
        var s = new XMLHttpRequest;
        s.open("GET", "https://api.enthusiastgaming.net/scripts/cdn.enthusiast.gg/script/eg-aps/release/eg-aps-bootstrap-v2.0.0.bundle.js?site=littlebigsnake.com", !0), s.onreadystatechange = function () {
            var t;
            4 == s.readyState && (200 <= s.status && s.status < 300 || 304 == s.status) && ((t = e.createElement("script")).type = "text/javascript", t.text = s.responseText, e.head.appendChild(t))
        }, s.send(null)
    }(document);
    <!-- Google Tag Manager -->
    (function (w, d, s, l, i) {
        w[l] = w[l] || [];
        w[l].push({
            'gtm.start':
                new Date().getTime(), event: 'gtm.js'
        });
        var f = d.getElementsByTagName(s)[0],
            j = d.createElement(s), dl = l != 'dataLayer' ? '&l=' + l : '';
        j.async = true;
        j.src =
            'https://www.googletagmanager.com/gtm.js?id=' + i + dl;
        j.addEventListener('load', function () {
            var _ge = new CustomEvent
            ('eg_gtm_loaded', {bubbles: true});
            d.dispatchEvent(_ge);
        });
        f.parentNode.insertBefore(j, f);
    })(window, document, 'script', 'dataLayer', 'GTM-TP9J9MD');
    <!-- End Google Tag Manager -->
})();


