var CONFIG = {
    fbClientId: "2082043035379162",
    gtmId: "GTM-MLS5M8H",
    cookieBotId: "bae0b2d1-7ec6-4658-9550-2bcb525ac5fc",
    yandexBannerId: "R-A-270193-4",
    checkMaintenance: true,
    isCanLoginAsFB: false,
    ads: {
        aggregators: {
            yg: {
                bannerData: []
            },
            yandex_vk: {
                bannerData: [{
                    width: 780, height: 125,
                    bannerType: STATIC.BANNER_TYPE_STATIC,
                    data: {id: "R-A-159294-835"}
                }]
            },
            appscentrum: {
                bannerData: [{
                    width: 780, height: 125,
                    bannerType: STATIC.BANNER_TYPE_STATIC,
                    data: {id: "104467", ad_unit_hash: "afb33c23f4f0eb476474a32dcba03daf"}
                }]
            },
            defaultBanners: {
                bannerData: [
                    {
                        width: 300,
                        id: STATIC.BANNER_START_300x600L,
                        bannerType: STATIC.BANNER_TYPE_STATIC,
                        height: 600,
                        conditions: {
                            screenWidthMin: 1500,
                        }
                    },
                    {
                        width: 300,
                        id: STATIC.BANNER_START_300x600R,
                        bannerType: STATIC.BANNER_TYPE_STATIC,
                        height: 600,
                        conditions: {
                            screenWidthMin: 1500,
                        }
                    },
                    {
                        width: 160,
                        id: STATIC.BANNER_START_160x600R,
                        bannerType: STATIC.BANNER_TYPE_STATIC,
                        height: 600,
                        conditions: {
                            screenWidthMin: 600,
                            screenWidthMax: 1499
                        }
                    },
                    {
                        width: 160,
                        id: STATIC.BANNER_START_160x600L,
                        bannerType: STATIC.BANNER_TYPE_STATIC,
                        height: 600,
                        conditions: {
                            screenWidthMin: 600,
                            screenWidthMax: 1499
                        }
                    },
                    {
                        id: STATIC.BANNER_GAME_RESULT_728x90,
                        width: 728,
                        height: 90,
                        bannerType: STATIC.BANNER_TYPE_BATTLE/*,
                        conditions: {
                            screenHeightMax: 849,
                        }*/
                    },
                    /*                    {
                                            id: STATIC.BANNER_GAME_RESULT_970x250,
                                            width: 970,
                                            height: 250,
                                            bannerType: STATIC.BANNER_TYPE_BATTLE,
                                            conditions: {
                                                screenHeightMin: 850,
                                            }
                                        },*/
                    {
                        id: STATIC.BANNER_VIDEO_728x90,
                        width: 728,
                        height: 90,
                        bannerType: STATIC.BANNER_TYPE_VIDEO,
                    }
                ]
            }
        },
        fb: {
            types: {
                videoRewarded: {
                    Default: {cpmstar: 100}
                },
                videoPreroll: {
                    Default: {cpmstar: 100}
                },
                default: {
                    Default: {cpmstar: 100}
                }
            }
        },
        vk: {
            types: {
                videoRewarded: {Default: {appscentrum: 100}},
                videoPreroll: {Default: {appscentrum: 100}},
                default: {}
            }
        },
        yg: {
            types: {
                videoRewarded: {Default: {yg: 100}},
                videoPreroll: {Default: {yg: 100}},
                default: {Default: {yg: 100}}
            }
        },
        web: {
            iframe: [
                {

                    referrers: [
                        "www.miniclip.com"
                    ],
                    //by ads type
                    default: {
                        //by counties
                        Default: {adinplay: 95, enthusiast_games: 5}
                    }
                    /*
                    referrers: [
                        "https://poki.com",
                        "https://kizi.com"
                    ],
                    //by ads type
                    default: {
                        //by counties
                        Default: {enthusiast_games: 100}
                    }
                    */
                }
            ],
            types: {
                /*videoRewarded: {
                    Default: {adinplay: 50, enthusiast_games:50}
                },
                videoPreroll: {
                    Default: {adinplay: 50, enthusiast_games:50}
                },
                fallback: {
                    Default: {adinplay: 100}
                },*/
                default: {
                    Default: {adinplay: 100}
                }
            }
        }
    }
};

CONFIG.ads.aggregators.adinplay = CONFIG.ads.aggregators.defaultBanners;
CONFIG.ads.aggregators.superawesome = CONFIG.ads.aggregators.defaultBanners;
CONFIG.ads.aggregators.enthusiast_games = CONFIG.ads.aggregators.defaultBanners;
CONFIG.ads.aggregators.playwire = CONFIG.ads.aggregators.defaultBanners;
CONFIG.ads.aggregators.cpmstar = CONFIG.ads.aggregators.defaultBanners;
