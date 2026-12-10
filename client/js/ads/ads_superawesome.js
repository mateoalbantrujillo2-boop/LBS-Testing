(function () {
    var aggregator = {
        banners: {},
        banner_intervals: {},
        empty_banners: {},
        test: false,
        init: function (data) {
            aggregator.test = window.urlParams && window.urlParams.superawesomeTest;

            if (aggregator.test) {
                this.banners[STATIC.BANNER_START_160x600R] = 31435;
                this.banners[STATIC.BANNER_START_160x600L] = 31435;
                this.banners[STATIC.BANNER_START_300x600R] = 31432;
                this.banners[STATIC.BANNER_START_300x600L] = 31432;
                this.banners[STATIC.BANNER_GAME_RESULT_728x90] = 31428;
                this.banners[STATIC.BANNER_VIDEO_728x90] = 31428;
            } else {
                this.banners[STATIC.BANNER_START_160x600R] = 66828;
                this.banners[STATIC.BANNER_START_160x600L] = 66828;
                this.banners[STATIC.BANNER_START_300x600R] = 66955;
                this.banners[STATIC.BANNER_START_300x600L] = 66955;
                this.banners[STATIC.BANNER_GAME_RESULT_728x90] = 66829;
                this.banners[STATIC.BANNER_VIDEO_728x90] = 66829;
            }

            var container = $('<div id="superawesome_video_container" class="ads_video_fullscreen_container"/>');
            $("#adsContainer").append(container);

            ADS.embedScript("//ads.superawesome.tv/v2/ads.js?video=true", "superawesomescript");
        },
        buildBannerCode: function (pType, p$Div) {
            var id = aggregator.banners[pType];
            if (id) {
                return '<div style="position: relative;" id="banner_' + id + '">' + '</div>';
            }
            return null;
        },
        onBannerShow: function (pType, p$Div) {
            var id = aggregator.banners[pType];
            p$Div = p$Div.find("#banner_" + id);

            function createDisplay() {
                var ad = new AwesomeDisplay(id);
                if (aggregator.test) {
                    ad = ad.test();
                }
                aggregator.empty_banners[pType] = false;                
                ad.onEmpty (function() {
                    console.log('SuperAwesomeAds: empty callback for ' + pType);
                    aggregator.empty_banners[pType] = true; 
                    ADS_BANNER.show(pType, true);
                })                
                p$Div.append(ad.element);
            }

            if (!window.AwesomeDisplay) {
                var interval = aggregator.banner_intervals[pType];
                if (!interval || interval <= 0) {
                    interval = setInterval(function () {
                        if (!window.AwesomeDisplay) {
                            return;
                        }
                        clearInterval(interval);
                        createDisplay();
                    }, 500);
                    aggregator.banner_intervals[pType] = interval;
                }
            } else {
                createDisplay();
            }
        },

        getBannerStatus: function($bannerDiv, pType) {
            if(aggregator.empty_banners[pType]) {
                return "no_data";
            }
            return undefined;
        },        
        showVideo: function (type) {
            if (typeof AwesomeVideo == "undefined" || !AwesomeVideo) {
                ADS.onAdsStatus(ADS.STATUS_BLOCKED);
                return;
            }
            var mov = document.getElementById("superawesome_video_container");
            try {
                //todo: test it, not sure that we can set it this way 
                var params = {interstitial: true};
                if (type == ADS.VIDEO_TYPE_INTERSTITIAL) {
                    params.skippable = true;
                }

                params.muted = false;
                params.autoplaying = true;
                params.startdelay = 0;

                /*var params = {
                    muted: false,
                    autoplaying: true,
                    startdelay: 0,
                    skippable: true,
                    playbackmethod: [2, 3]
                }*/

                var vid = new AwesomeVideo(aggregator.test ? 30479 : 66781, aggregator.test, mov, false);

                // add callbacks
                vid.onError(function () {
                    if(!ADS.showVideoFallback()) {
                        closeWithStatus(ADS.STATUS_ERROR)
                    }
                });
                vid.onEmpty(function () {
                    if(!ADS.showVideoFallback()) {
                        closeWithStatus(ADS.STATUS_NO_ADS)                        
                    }
                });
                vid.onFinished(function () {
                    closeWithStatus(ADS.STATUS_COMPLETE);
                });

                var closeWithStatus = function (status) {
                    $("#adsBackground").hide();
                    ADS.onAdsStatus(status);
                };

                // write the video
                vid.write();
                $("#adsBackground").show();

            } catch (e) {
                ADS.onAdsStatus(ADS.STATUS_EXCEPTION, {name: e.name, message: e.message, stack: e.stack});
            }
        },


        enableCookie: function (isEnabled) {
        }
    };
    ADS.initAggregator(ADS.TYPE_SUPER_AWESOME, aggregator);
})();


