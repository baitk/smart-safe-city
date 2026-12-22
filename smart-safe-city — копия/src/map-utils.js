(function () {
    const center = [42.8746, 74.5698];

    const CARTO_API_KEY = 'cb1_5tu4_1_ace4d54d4d44c669284ec369';

    window.createBishkekMap = function (container, options) {
        const config = options || {};

        const map = L.map(container, {
            center: config.center || center,
            zoom: config.zoom || 13,
            minZoom: config.minZoom === undefined ? 11 : config.minZoom,
            maxZoom: config.maxZoom || 19,
            zoomControl: true,
            preferCanvas: true
        });

        // Основная карта CARTO с API-ключом
        const primaryTiles = L.tileLayer(
            'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=' + CARTO_API_KEY,
            {
                attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
                maxZoom: 19,
                updateWhenIdle: true,
                keepBuffer: 2
            }
        );

        let fallbackStarted = false;

        // Резервная карта OpenStreetMap
        primaryTiles.once('tileerror', function () {
            if (fallbackStarted || !map.hasLayer(primaryTiles)) return;

            fallbackStarted = true;
            map.removeLayer(primaryTiles);

            L.tileLayer(
                'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
                {
                    attribution: '&copy; OpenStreetMap contributors',
                    subdomains: 'abc',
                    maxZoom: 19
                }
            ).addTo(map);
        });

        primaryTiles.addTo(map);

        if (typeof ResizeObserver !== 'undefined') {
            const resizeObserver = new ResizeObserver(function () {
                map.invalidateSize({ pan: false });
            });

            resizeObserver.observe(container);

            map.once('unload', function () {
                resizeObserver.disconnect();
            });
        } else {
            requestAnimationFrame(function () {
                map.invalidateSize({ pan: false });
            });
        }

        return map;
    };
})();