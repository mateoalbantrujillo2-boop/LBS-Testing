var SocialBar = window.SocialBar = {
    ACTION_INVITE_FRIENDS: "inviteFriends",
    ACTION_INVITE_FRIEND: "inviteFriend",
    ACTION_PLAY_WITH_FRIEND: "playWithFriend",
    ACTION_SHOW_FRIEND: "showFriend",

    _socialBar: null,
    _slots: null,
    _slotsContainer: null,
    _friendsOffset: 0,
    _friends: null,
    _socialFriendsInfo: null,
    _friendsGameInfo: null,
    _friendsStateInfo: null,
    _isInited: false,
    _isShown: true,
    _requestedFriends: [],
    _friendsToRequest: [],
    _friendsGameInfoGeted: false,
    _onFriendsGameInfoGet: null,
    onSlotAction: null,
    requestFriendsHandler: null,
    interval: -1,

    init: function (pSocialBar) {
        SocialBar._socialBar = $(pSocialBar);
        if (!SocialBar._isInited) {
            SocialBar.initUI();
            SocialBar.draw();
        }
    },
    initUI: function () {
        SocialBar._isInited = true;

        SocialBar.createSlot("invite", SocialBar._socialBar);


        var $div = $('<div name="slots" class="social_bar_slots">');
        SocialBar._socialBar.append($div);
        SocialBar._slotsContainer = $div;
        SocialBar.createLeft(SocialBar._slotsContainer);
        SocialBar.createRight(SocialBar._slotsContainer);
        var $buttonInvite = SocialBar._socialBar.children("div[name=button_invite]");
        $buttonInvite.on("click", null, SocialBar.onSlotClick);
        var $left = SocialBar._slotsContainer.children("div[name=left]");
        var $buttonLeft = $left.children("div[name=button_left]");
        $buttonLeft.click(SocialBar.scrollLeft);
        var $buttonStart = $left.children("div[name=button_start]");
        $buttonStart.click(SocialBar.scrollToStart);
        var $right = SocialBar._slotsContainer.children("div[name=right]");
        var $buttonRight = $right.children("div[name=button_right]");
        $buttonRight.click(SocialBar.scrollRight);
        var $buttonEnd = $right.children("div[name=button_end]");
        $buttonEnd.click(SocialBar.scrollToEnd);

        SocialBar.recreateSlots();

        $(window).resize(function () {
            SocialBar.recreateSlots();
        });
    },
    recreateSlots: function () {
        var slotWidth = SocialBar.getSlotWidth();
        var state = SocialBar._socialBar.css("display");
        SocialBar._socialBar.css({display: "flex"});
        var slotsMaxWidth = SocialBar._slotsContainer.width();
        SocialBar._socialBar.css({display: state});
        var slotsCount = Math.floor(slotsMaxWidth / slotWidth);
        SocialBar.setSlotsCount(slotsCount);
    },
    createLeft: function (p$Container) {
        var divString = '<div name="left" class="social_bar_left">' +
            '<div name="button_left" class="social_bar_arrow_button social_bar_button_left">' +
            '</div>' +
            '<div name="button_start" class="social_bar_arrow_button social_bar_button_start">' +
            '</div>' +
            '</div>';
        var $div = $(divString);
        p$Container.append($div);
    },
    _slotsCount: 0,
    setSlotsCount: function (pCount) {
        if (pCount < 2) {
            return;
        }
        if (SocialBar._slotsCount == pCount) {
            return;
        }
        SocialBar._slotsCount = pCount;
        SocialBar._slotsContainer.children("div[name=slot]").remove();
        var $right = SocialBar._slotsContainer.children("div[name=right]");
        SocialBar.createSlot("left", null, $right);
        for (var i = 3; i < pCount; i++) {
            SocialBar.createSlot("center", null, $right);
        }
        SocialBar.createSlot("right", null, $right);
        SocialBar._slots = [];
        var slots = SocialBar._slotsContainer.children("div[name=slot]");
        for (var i = 0; i < slots.length; i++) {
            var $slot = $(slots[i]);
            var slot = SocialBar.getSlot($slot);
            SocialBar._slots.push(slot);
        }

        SocialBar.draw();
    },
    createRight: function (p$Container) {
        var divString = '<div name="right" class="social_bar_right">' +
            '<div name="button_right" class="social_bar_arrow_button social_bar_button_right">' +
            '</div>' +
            '<div name="button_end" class="social_bar_arrow_button social_bar_button_end">' +
            '</div>' +
            '</div>';
        var $div = $(divString);
        p$Container.append($div);
    },
    createSlot: function (pType, p$Container, p$Before) {
        switch (pType) {
            case "invite":
                var divString = '<div name="button_invite" class="social_bar_slot_invite">' +
                    '<div name="title" lang-tag="invite">' +
                    '</div>' +
                    '</div>';
                var $div = $(divString);
                $div.children("div[name=title]").html(Localization.getString("invite"));
                break;
            case "left":
                divString = '<div class="social_bar_slot social_bar_left_slot" name="slot">' +
                    '<img name="image" src="img/image_stroke.png"/>' +
                    '<div name="title" lang-tag="invite"></div>' +
                    '<div name="add"></div>' +
                    '<div name="mass"></div>' +
                    '<img name="online_icon" src="img/icon_online.png"/>' +
                    '<img name="add_friend_icon" src="img/icon_add_friend.png"/>' +
                    '<img name="vip" src="img/vip_icon.png"/>' +
                    '<div class="social_bar_slot_button" name="button">' +
                    '<div name="label">ОК</div>' +
                    '</div>' +
                    '<div name="level">15</div>' +
                    '</div>'
                $div = $(divString);
                break;
            case "right":
                divString = '<div class="social_bar_slot social_bar_right_slot" name="slot">' +
                    '<img name="image" src="img/image_stroke.png"/>' +
                    '<div name="title" lang-tag="invite"></div>' +
                    '<div name="add"></div>' +
                    '<div name="mass"></div>' +
                    '<img name="online_icon" src="img/icon_online.png"/>' +
                    '<img name="add_friend_icon" src="img/icon_add_friend.png"/>' +
                    '<img name="vip" src="img/vip_icon.png"/>' +
                    '<div class="social_bar_slot_button" name="button">' +
                    '<div name="label">ОК</div>' +
                    '</div>' +
                    '<div name="level">15</div>' +
                    '</div>';
                $div = $(divString);
                break;
            default:
                divString = '<div class="social_bar_slot" name="slot">' +
                    '<img name="image" src="img/image_stroke.png"/>' +
                    '<div name="title" lang-tag="invite"></div>' +
                    '<div name="add"></div>' +
                    '<div name="mass"></div>' +
                    '<img name="online_icon" src="img/icon_online.png"/>' +
                    '<img name="add_friend_icon" src="img/icon_add_friend.png"/>' +
                    '<img name="vip" src="img/vip_icon.png"/>' +
                    '<div class="social_bar_slot_button" name="button">' +
                    '<div name="label">ОК</div>' +
                    '</div>' +
                    '<div name="level">15</div>' +
                    '</div>';
                $div = $(divString);
                break;
        }
        if ($div) {
            if (p$Before) {
                $div.insertBefore(p$Before);
            } else {
                p$Container.append($div);
            }
        }
        return $div;
    },
    getSlotWidth: function () {
        var $tempSlot = $('<div class="social_bar_slot" style="position: fixed">');
        SocialBar._socialBar.append($tempSlot);
        var result = $tempSlot.width();
        $tempSlot.remove();
        return result;
    },
    scrollRight: function () {
        SocialBar.setFriendsOffset(SocialBar._friendsOffset + 1);
    },
    scrollLeft: function () {
        SocialBar.setFriendsOffset(SocialBar._friendsOffset - 1);
    },
    scrollToStart: function () {
        SocialBar.setFriendsOffset(0);
    },
    scrollToEnd: function () {
        SocialBar.setFriendsOffset(SocialBar.getMaxOffset());
    },
    setFriendsOffset: function (pValue) {
        var maxOffset = SocialBar.getMaxOffset();
        if (pValue > maxOffset) {
            pValue = maxOffset;
        }
        if (pValue < 0) {
            pValue = 0;
        }
        if (SocialBar._friendsOffset == pValue) {
            return;
        }
        SocialBar._friendsOffset = pValue;
        SocialBar.draw();
    },
    getFriendsOffset: function () {
        return SocialBar._friendsOffset;
    },
    getMaxOffset: function () {
        if (!SocialBar._friends || !SocialBar._slots) {
            return 0;
        }
        return SocialBar._friends.length - SocialBar._slots.length;
    },

    draw: function () {
        if (!SocialBar._isInited) {
            return;
        }
        var slots = SocialBar._slots;
        var l = slots.length;
        var friends = SocialBar._friends;
        var fl;
        if (friends) {
            fl = SocialBar._friends.length;
        } else {
            fl = 0;
        }

        for (var i = 0; i < l; i++) {
            var slot = slots[i];
            var friend = null;
            var friendIndex = SocialBar._friendsOffset + i;
            if (friendIndex < fl) {
                friend = friends[friendIndex];
                var friendGameInfo;
                if (SocialBar._friendsGameInfo && friend.id in SocialBar._friendsGameInfo) {
                    friendGameInfo = SocialBar._friendsGameInfo[friend.id];
                } else {
                    friendGameInfo = null;
                }

                var friendStateInfo;
                if (SocialBar._friendsStateInfo && friend.id in SocialBar._friendsStateInfo) {
                    friendStateInfo = SocialBar._friendsStateInfo[friend.id];
                } else {
                    friendStateInfo = null;
                }

                slot.setSociaFriendData(friend);
                slot.setGameFriendData(friendGameInfo);
                slot.setStateFriendData(friendStateInfo);
            } else {
                slot.setSociaFriendData(null);
                slot.setGameFriendData(null);
                slot.setStateFriendData(null);
            }
        }

        if (SocialBar._requestedFriends.length == 0 && SocialBar._friendsToRequest.length > 0) {
            for (var i = 0; i < SocialBar._friendsToRequest.length; i++) {
                SocialBar._requestedFriends.push(SocialBar._friendsToRequest[i]);
            }

            if (SocialBar.requestFriendsHandler) {
                if (SocialBar.requestFriendsHandler(SocialBar._requestedFriends)) {
                    SocialBar._friendsToRequest.length = 0;
                }
            }
        }
    },
    setFriendsGameInfo: function (pFriendsGameInfo) {
        if (typeof pFriendsGameInfo == "string") {
            pFriendsGameInfo = JSON.parse(pFriendsGameInfo);
        }

        if (!SocialBar._friendsGameInfoGeted) {
            SocialBar._friendsGameInfoGeted = true;
            if (SocialBar._onFriendsGameInfoGet) {
                SocialBar._onFriendsGameInfoGet();
            }
        }
        SocialBar._requestedFriends.length = 0; //TODO REMOVE ONLY GETTED FRIENDS
        SocialBar._friendsGameInfo = pFriendsGameInfo;
        SocialBar.updateFriends();
        SocialBar.draw();
    },
    setFriendsStatus: function (pFriendsStateInfo) {
        if (typeof pFriendsStateInfo == "string") {
            pFriendsStateInfo = JSON.parse(pFriendsStateInfo);
        }
        SocialBar._friendsStateInfo = pFriendsStateInfo;
        SocialBar.draw();
    },
    setFriends: function (pFriends) {
        SocialBar._socialFriendsInfo = pFriends;
        SocialBar.updateFriends();
        SocialBar.draw();
    },
    updateFriends: function () {
        if (SocialBar._socialFriendsInfo) {
            if (SocialBar._friendsGameInfo) {
                var friends = [];
                for (var i = 0; i < SocialBar._socialFriendsInfo.length; i++) {
                    var friend = SocialBar._socialFriendsInfo[i];
                    if (friend.id in SocialBar._friendsGameInfo) {
                        friends.push(friend);
                    } else {
                        if (SocialBar._friendsToRequest.indexOf(friend.id) == -1 && SocialBar._requestedFriends.indexOf(friend.id) == -1) {
                            SocialBar._friendsToRequest.push(friend.id);
                        }
                    }
                }
                SocialBar._friends = friends;
            } else {
                for (var i = 0; i < SocialBar._socialFriendsInfo.length; i++) {
                    var friend = SocialBar._socialFriendsInfo[i];
                    if (SocialBar._friendsToRequest.indexOf(friend.id) == -1 && SocialBar._requestedFriends.indexOf(friend.id) == -1) {
                        SocialBar._friendsToRequest.push(friend.id);
                    }
                }
            }
        } else {
            SocialBar._friends = null;
        }
    },
    show: function (pIsShow) {
        SocialBar._isShown = pIsShow;
        if (pIsShow) {
            if (!SocialBar._isInited) {
                SocialBar.initUI();
                SocialBar.draw();
            }
            SocialBar._socialBar.css({display: "flex"});
        } else {
            SocialBar._socialBar.css({display: "none"});
        }
    },
    getSlot: function ($Slot) {
        var slot = {
            socialName: null,
            socialPhotoUrl: null,

            rankIndex: -1,
            nickname: -1,
            level: -1,
            vip: false,
            accountId: -1,
            canPlay: false,
            mass: null,
            online: false,
            canAddToFriends: false,
            badPing: false,
            drawName: function () {
                var $title = $Slot.children("div[name=title]");
                if (slot.socialName) {
                    var title = "";
                    if (slot.rankIndex >= 0 && slot.nickname) {
                        title += '<div name="rank"><div name="image"></div></div>' + '<div name="nickname">' + slot.nickname + '</div>';
                    }
                    title += '<div name="name">' + slot.socialName + '</div>';
                    $title.html(title);
                    if (slot.rankIndex >= 0 && slot.nickname) {
                        var $rank = $title.children("div[name=rank]");
                        var $rankImage = $rank.children("div[name=image]");
                        $rankImage.css({"background-image": "url(../img/rank/rankIcon" + SocialBar.getDoubleDigitFormat(10 - slot.rankIndex) + ".png)"});
                        $title.css({top: "58px"});
                    } else {
                        $title.css({top: ""});
                    }
                } else {
                    $title.css({top: ""});
                    $title.html(Localization.getString("invite"));
                }
            },
            drawButton: function () {
                var $button = $Slot.children("div[name=button]");
                var $buttonLabel = $button.children("div[name=label]");
                if (slot.canPlay) {
                    var str = '<div style="position: relative;display:  inline-block;padding-left: 3px;"><p style="bottom: 6px;margin: 0px;position:  relative;">' + Localization.getString("play") + '</p></div>';
                    var pingIcon = slot.badPing ? "../img/ping1.png" : "../img/ping4.png";
                    var pingStr = '<div style="display: inline-block;position: relative; "><img src=' + pingIcon + ' style="height: 18px; position:  relative; bottom: 2px; "></div>';
                    $buttonLabel.html(pingStr + str);
                    $button.show();
                    return;
                }
                if (slot.canAddToFriends) {
                    $buttonLabel.html(Localization.getString("to_friends"));
                    $button.show();
                    return;
                }
                $button.hide();
            },
            drawStateIcon: function () {
                var $add_friend_icon = $Slot.children("img[name=add_friend_icon]");
                var $online_icon = $Slot.children("img[name=online_icon]");

                if (slot.canAddToFriends) {
                    $add_friend_icon.show();
                    $online_icon.hide();
                    return;
                }

                if (slot.online) {
                    $add_friend_icon.hide();
                    $online_icon.show();
                    return;
                }

                $add_friend_icon.hide();
                $online_icon.hide();
            },
            setSocialName: function (pSocialName) {
                if (slot.socialName == pSocialName) {
                    return;
                }
                slot.socialName = pSocialName;
                slot.drawName();
            },
            setSocialPhotoUrl: function (pPhotoUrl) {
                if (slot.socialPhotoUrl == pPhotoUrl) {
                    return;
                }
                slot.socialPhotoUrl = pPhotoUrl;
                var $image = $Slot.children("img[name=image]");
                if (pPhotoUrl) {
                    $image.css({"background-image": "url(" + pPhotoUrl + ")"})
                    $image.show();
                } else {
                    $image.hide();
                }
            },
            setVip: function (value) {
                if (slot.vip == value) {
                    return;
                }
                slot.vip = value;
                var $vip = $Slot.children("img[name=vip]");
                if (value) {
                    $vip.show();
                } else {
                    $vip.hide();
                }
            },
            setRankIndex: function (value) {
                if (slot.rankIndex == value) {
                    return;
                }
                slot.rankIndex = value;
                slot.drawName();
            },
            setNickname: function (value) {
                if (slot.nickname == value) {
                    return;
                }
                slot.nickname = value;
                slot.drawName();
            },
            setLevel: function (value) {
                if (slot.level == value) {
                    return;
                }
                slot.level = value;
                var $level = $Slot.children("div[name=level]");
                if (value > 0) {
                    $level.html(value);
                    $level.show();
                } else {
                    $level.hide();
                }
            },
            setCanPlay: function (value) {
                if (slot.canPlay == value) {
                    return;
                }
                slot.canPlay = value;
                slot.drawButton();
            },
            setMass: function (value) {
                if (slot.mass == value) {
                    return;
                }
                slot.mass = value;
                var $mass = $Slot.children("div[name=mass]");
                if (value) {
                    $mass.html(value);
                    $mass.show();
                } else {
                    $mass.hide();
                }
            },
            setOnline: function (value) {
                if (slot.online == value) {
                    return;
                }
                slot.online = value;
                slot.drawStateIcon();
            },
            setCanAddToFriends: function (value) {
                if (slot.canAddToFriends == value) {
                    return;
                }
                slot.canAddToFriends = value;
                slot.drawButton();
                slot.drawStateIcon();
            },
            setBadPing: function (value) {
                if (slot.badPing == value) {
                    return;
                }
                slot.badPing = value;
                slot.drawButton();
            },
            setStateFriendData: function (pStateFriendData) {
                if (pStateFriendData) {
                    slot.setMass(pStateFriendData.mass);
                    slot.setCanPlay(pStateFriendData.canPlay);
                    slot.setOnline(pStateFriendData.online);
                    slot.setCanAddToFriends(pStateFriendData.canAddToFriends);
                    slot.setBadPing(pStateFriendData.badPing);
                } else {
                    slot.setCanPlay(false);
                    slot.setMass(null);
                    slot.setOnline(false);
                    slot.setCanAddToFriends(false);
                    slot.setBadPing(false);
                }
            },
            setGameFriendData: function (pGameFriendData) {
                if (pGameFriendData) {
                    slot.accountId = pGameFriendData.accountId;
                    slot.setVip(pGameFriendData.vip);
                    slot.setRankIndex(pGameFriendData.rankIndex);
                    slot.setNickname(pGameFriendData.name);
                    slot.setLevel(pGameFriendData.level);
                } else {
                    slot.accountId = -1;
                    slot.setVip(false);
                    slot.setRankIndex(-1);
                    slot.setNickname(null);
                    slot.setLevel(-1);
                }
            },
            setSociaFriendData: function (pFriend) {
                var $add = $Slot.children("div[name=add]");
                if (pFriend) {
                    slot.setSocialName(pFriend.first_name);
                    slot.setSocialPhotoUrl(pFriend.photo_url);
                    $add.hide();
                } else {
                    slot.setSocialName(null);
                    slot.setSocialPhotoUrl(null);
                    $add.show();
                }
            },
            onSlotOver: function (event) {
                var $add = $Slot.children("div[name=add]");
                if ($add.css('display') != 'none') {
                    $add.css({"background-position-y": event.data ? "0px" : "-53px"});
                }

                var $button = $Slot.children("div[name=button]");
                if (event.data) {
                    $button.css({visibility: "visible"});
                } else {
                    $button.css({visibility: "hidden"});
                }
            }
        };
        $Slot.on("mouseover", true, slot.onSlotOver);
        $Slot.on("mouseout", false, slot.onSlotOver);
        $Slot.on("click", slot, SocialBar.onSlotClick);
        return slot;
    },
    onSlotClick: function (event) {
        if (!SocialBar.onSlotAction) {
            return;
        }
        var slot = event.data;
        if (!slot) {
            SocialBar.onSlotAction(SocialBar.ACTION_INVITE_FRIENDS);
            return;
        }
        if (!slot.socialName) {
            SocialBar.onSlotAction(SocialBar.ACTION_INVITE_FRIENDS);
            return;
        }
        if (slot.canAddToFriends) {
            SocialBar.onSlotAction(SocialBar.ACTION_INVITE_FRIEND, slot.accountId);
            return;
        }
        if (slot.canPlay) {
            SocialBar.onSlotAction(SocialBar.ACTION_PLAY_WITH_FRIEND, slot.accountId);
            return;
        }
        if (slot.accountId > 0) {
            SocialBar.onSlotAction(SocialBar.ACTION_SHOW_FRIEND, slot.accountId);
            return;
        }
    },
    getDoubleDigitFormat: function (pValue) {
        return pValue < 10 ? "0" + pValue : pValue;
    }

}