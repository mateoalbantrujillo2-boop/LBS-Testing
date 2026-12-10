var XSOLLA = {
    init: function (options) {
        XPayStationWidget.init(options);
        XPayStationWidget.on(XPayStationWidget.eventTypes.CLOSE, XSOLLA.onClose);
        XPayStationWidget.on(XPayStationWidget.eventTypes.OPEN, XSOLLA.onOpen);
    },
    openWidget: function (options) {
        XSOLLA.init(options);
        XPayStationWidget.open();
    },
    onClose: function (event, data) {
        APP.onPayWindowClosed();
    },
    onOpen: function (event, data) {
        APP.onPayWindowOpened();
    }
}


