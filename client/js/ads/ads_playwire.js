(function () {
    var aggregator = {
        banners: {},
        _playVideoTimeout: 0,
        _callbacked: false,
        _success: true,
        _hasRewarded: false,

        init: function (data) {
            this.banners[STATIC.BANNER_GAME_RESULT_728x90] = "leaderboard_btf";
            this.banners[STATIC.BANNER_GAME_RESULT_300x600] = "";
            this.banners[STATIC.BANNER_START_728x90] = "";
            this.banners[STATIC.BANNER_START_160x600R] = "sky_atf";
            this.banners[STATIC.BANNER_START_160x600L] = "sky_atf";
            this.banners[STATIC.BANNER_START_300x600R] = "sky_btf";
            this.banners[STATIC.BANNER_START_300x600L] = "sky_btf";
            this.banners[STATIC.BANNER_VIDEO_728x90] = "leaderboard_atf";


            var ramp = window.ramp = window.ramp || {};
            ramp.que = ramp.que || [];
            ramp.passiveMode = true;

            window.addEventListener("rewardedAdVideoRewardReady", () => {
                this._hasRewarded = true;
                console.log(
                    "%c Rewarded Video is ready to be filled",
                    "color: white; background: green; font-size: 16px; font-weight: bold; padding: 4px; border-radius: 4px;"
                )
            });
            /*
            // Event: Reward granted
            window.addEventListener("rewardedAdRewardGranted", () =>
                console.log(
                    "%c Rewarded Ad Reward Granted",
                    "color: white; background: red; font-size: 16px; font-weight: bold; padding: 4px; border-radius: 4px;"
                )
            );
            
             */
            window.ramp.que.push(()=> {
                console.log("[ads_playwire]", 'First push in que.push()');
                window.ramp.spaAds({
                    ads:[
                        { type: 'rewarded_ad_video' }
                    ],
                    countPageview:true,
                    path: location.pathname
                })                
            });
            
            window.ramp.onPlayerReady = function () {
                console.log("[ads_playwire]", 'onPlayerReady');
                Bolt.on('precontent_ad_video', Bolt.BOLT_AD_STARTED, function () {
                    console.log("[ads_playwire]", 'Bolt.BOLT_AD_STARTED');
                    clearTimeout(aggregator._playVideoTimeout);
                    
                });
                Bolt.on('precontent_ad_video', Bolt.BOLT_AD_ERROR, function () {
                    aggregator._success = false;
                    console.log("[ads_playwire]", 'Bolt.BOLT_AD_ERROR');
                });
                Bolt.on('precontent_ad_video', 'showHiddenContainer', function () {
                    console.log("[ads_playwire]", 'showHiddenContainer');
                    if (aggregator._callbacked)
                        return;

                    aggregator._success = true;
                    aggregator._callbacked = true;
                    setTimeout(aggregator.onVideoFinish, 1000);
                });
                
            };

            var containerString = '<div id="playwire_video_container">';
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
            element.append($('<div id="playwire_precontent_container"/>'));
            $("#adsContainer").append(element);
            ADS.embedScript("//cdn.intergient.com/1025328/76340/ramp.js", "lbsramp", false);
        },
        buildBannerCode: function (pType, p$Div) {
            var playwireType = this.banners[pType];
            if (playwireType) {
                return '<div style="position: relative;" id="' + pType + '"/>';
            }
            return null;
        },
        onBannerShow: function (pType, p$Div) {
            var playwireType = this.banners[pType];
            console.log("[ads_playwire]", 'onBannerShow ' + pType + '(' + playwireType + ')');
            if (playwireType) {
                window.ramp.que.push(()=>{
                    console.log("[ads_playwire]", 'ramp.spaAddAds type:' + playwireType + 'selectorId: ' + pType);
                    window.ramp.spaAddAds([{
                        type: playwireType,
                        selectorId: pType
                    }]);

                    if (pType === STATIC.BANNER_GAME_RESULT_728x90) {
                        console.log("[ads_playwire]", 'ramp.spaAddAds type: corner_ad_video');
                        window.ramp.spaAddAds([{type:'corner_ad_video'}]);
                    }
                    
                })
            }
        },
        onBannerHide: function (pType, p$Div) {
            var playwireType = this.banners[pType];
            console.log("[ads_playwire]", 'onBannerShow ' + pType + '(' + playwireType + ')');
            window.ramp.que.push(() => {
                window.ramp.destroyUnits(playwireType);
                if (pType === STATIC.BANNER_GAME_RESULT_728x90) {
                    console.log("[ads_playwire]", 'ramp.destroyUnits: corner_ad_video');
                    window.ramp.destroyUnits('corner_ad_video');
                }
            });
        },
        showVideo: function (type) {
            console.log("[ads_playwire]", 'showVideo ' + type);
            if (type !== ADS.VIDEO_TYPE_REWARDED && type !== ADS.VIDEO_TYPE_INTERSTITIAL) {
                return;
            }
            
            $("#adsBackground").show();
            $("#playwire_video_container").show();

            switch (type) {
                case ADS.VIDEO_TYPE_REWARDED:
                    if (!this._hasRewarded) {
                        this._success = false;
                        this.onVideoFinish();                        
                        return;
                    }
                    this._hasRewarded = false;
                    window.ramp.que.push(() => {
                        console.log("[ads_playwire]", 'manuallyCreateRewardUi call');
                        window.ramp.manuallyCreateRewardUi({
                            skipConfirmation: true
                        }).then(() => {
                            this._success = true;
                            console.log("[ads_playwire]", 'manuallyCreateRewardUi: ✅ Reward granted');
                            this.onVideoFinish();
                        }).catch((error) => {
                            this._success = false;
                            this.onVideoFinish();
                            console.log("[ads_playwire]", 'manuallyCreateRewardUi: ❌ error', error);
                        })
                    })
                    break;
                case ADS.VIDEO_TYPE_INTERSTITIAL:
                    this._callbacked = false;
                    this._success = false;
                    this._playVideoTimeout = setTimeout(this.onVideoTimeout, 15000);
                    window.ramp.que.push(() => {
                        console.log("[ads_playwire]", 'spaAddAds precontent_ad_video');
                        window.ramp.spaAddAds([{type: 'precontent_ad_video'}]);
                    });
                    break;
            }
        },
        onVideoTimeout: function () {
            console.log("[ads_playwire]", 'onVideoTimeout');
            this._callbacked = true;
            this._success = false;
            this.onVideoFinish();
        },
        onVideoFinish: function () {
            console.log("[ads_playwire]", 'onVideoFinish, status=' + this._success);
            clearTimeout(this._playVideoTimeout);
            if (this._success) {
                ADS.onAdsStatus(ADS.STATUS_COMPLETE);
            } else {
                ADS.onAdsStatus(ADS.STATUS_NO_ADS);
            }
            var isRewarded = ADS.lastVideoType === ADS.VIDEO_TYPE_REWARDED;
            window.ramp.destroyUnits(isRewarded ? 'rewarded_ad_video' : 'precontent_ad_video');
            $("#adsBackground").hide();
            $("#playwire_video_container").hide();
        },
        enableCookie: function (isEnabled) {

        }
    };
    ADS.initAggregator(ADS.TYPE_PLAYWIRE, aggregator);
})();