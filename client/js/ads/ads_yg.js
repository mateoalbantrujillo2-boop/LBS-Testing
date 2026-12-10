(function () {
    var aggregator = {
        banners: {},
        _playVideoTimeout: 0,
        _rewardAchieved: false,
        init: function (data) {
        },
        onVideoClosedWithStatus: function (status) {
            clearTimeout(aggregator._playVideoTimeout);
            ADS.onAdsStatus(status);
        },
        buildBannerCode: function (pType, p$Div) {
            return null;
        },
        onBannerShow: function (pType, p$Div) {
        },
        onBannerHide: function (id) {
        },
        onVideoTimeout: function () {
            aggregator.onVideoClosedWithStatus(ADS.STATUS_ERROR);
        },
        isCanShowAds: function (adsType) {
            if (adsType == ADS.BANNER) {
                return false;
            }

            if (adsType == ADS.VIDEO_TYPE_REWARDED) {
                return true;
            }

            //If player has adsfree purchase, non rewarded ads returns close
            return true;
        },
        showVideo: function (type) {
            switch (type) {
                case ADS.VIDEO_TYPE_REWARDED:
                    aggregator._rewardAchieved = false;
                    ysdk.adv.showRewardedVideo({
                        callbacks: {
                            onOpen: () => {
                                clearTimeout(aggregator._playVideoTimeout);
                            },
                            onRewarded: () => {
                                aggregator._rewardAchieved = true;
                            },
                            onClose: () => {
                                aggregator.onVideoClosedWithStatus(aggregator._rewardAchieved ? ADS.STATUS_COMPLETE : ADS.STATUS_SKIPPED);
                            },
                            onError: (error) => {
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_ERROR);
                            },
                        }
                    });

                    aggregator._playVideoTimeout = setTimeout(aggregator.onVideoTimeout, 15000);
                    break;
                case ADS.VIDEO_TYPE_INTERSTITIAL:
                    ysdk.adv.showFullscreenAdv({
                        callbacks: {
                            onOpen: function () {
                                clearTimeout(aggregator._playVideoTimeout);
                            },
                            onClose: function (wasShown) {
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_COMPLETE);
                            },
                            onError: function (error) {
                                aggregator.onVideoClosedWithStatus(ADS.STATUS_ERROR);
                            },
                        }
                    });


                    aggregator._playVideoTimeout = setTimeout(aggregator.onVideoTimeout, 10000);
                    break;
            }
        },
        enableCookie:
            function (isEnabled) {

            }
    };
    ADS.initAggregator(ADS.TYPE_YG, aggregator);
})
();


