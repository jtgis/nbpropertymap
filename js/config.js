/* ==========================================================================
   config.js - Data source addresses, flood scenarios and unit factors
   ========================================================================== */

const PropertyConfig = (function () {
    'use strict';

    const GEONB = 'https://geonb.snb.ca/arcgis/rest/services';
    const GEONB_IMG = 'https://geonb.snb.ca/image/rest/services';

    const URLS = {
        // Property Assessment Numbers with assessment data (Service New Brunswick)
        PAN_SERVICE: GEONB + '/GeoNB_SNB_Pan/MapServer',
        PAN_LAYER:   GEONB + '/GeoNB_SNB_Pan/MapServer/0',

        // Digital property maps: legal parcel boundaries with PIDs
        PID_SERVICE: GEONB + '/GeoNB_SNB_Parcels/MapServer',

        // Address New Brunswick civic address points
        ADDRESS_SERVICE: GEONB + '/GeoNB_DPS_Civic_Address/MapServer',
        ADDRESS_LAYER:   GEONB + '/GeoNB_DPS_Civic_Address/MapServer/0',

        // Wetlands (Environment and Local Government)
        WETLAND_SERVICE: GEONB + '/GeoNB_ENV_Wetlands/MapServer',
        WETLAND_LAYER:   GEONB + '/GeoNB_ENV_Wetlands/MapServer/2',
        PSW_LAYER:       GEONB + '/GeoNB_ENV_Wetlands/MapServer/1',

        // Older local flood hazard maps (1:20 and 1:100 year lines, ice-jam zones)
        FLOOD_SERVICE:      GEONB + '/GeoNB_ENV_Flood/MapServer',
        FLOOD_HAZARD_LAYER: GEONB + '/GeoNB_ENV_Flood/MapServer/2',

        // 1 m LiDAR bare-earth DEM, metres above sea level (CGVD2013)
        DEM:       GEONB_IMG + '/Elevation/DEM_Raw_MNE_Brut/ImageServer',
        HILLSHADE: GEONB_IMG + '/Elevation/DEM_Hillshade_Multi_MNE_Ombrage_Multiple/ImageServer',
        SLOPE:     GEONB_IMG + '/Elevation/DEM_Slope_Degree_MNE_Pente_Degre/ImageServer',
        SHADED:    GEONB_IMG + '/Elevation/DEM_Shaded_Relief_MNE_Relief_Ombre/ImageServer',

        NB_OUTLINE: 'https://services6.arcgis.com/MgHatnn8VBHh0mIt/ArcGIS/rest/services/Canada_Province_Boundary/FeatureServer/2/query'
            + '?where=PRENAME%3D%27New%20Brunswick%27&outFields=PRENAME&outSR=4326&returnGeometry=true&f=geojson'
            + '&maxAllowableOffset=0.005&geometryPrecision=4'
    };

    /*
     * Provincial flood hazard maps (2025 update). Each service is a 1 m
     * raster of the flood WATER LEVEL (metres, same LiDAR datum as the DEM),
     * clipped to the flooded area, so a pixel with data is a flooded pixel.
     * "HighRisk" is the 1-in-20 year flood (5% chance in any year) and
     * "LowRisk" the 1-in-100 year flood (1% chance); "2010" is present-day
     * climate and "2100" includes climate change to the year 2100.
     * Checked: GNB's own depth raster for the HighRisk 2100 flood is
     * described as "1:20 year return period, 5% AEP", and in downtown
     * Fredericton the LowRisk 2100 level (9.80 m) is above HighRisk (9.00 m).
     * Depth at a point = water level - ground level from the DEM.
     */
    const FLOOD = [
        { key: 'f20now',  label: '1-in-20 year flood, today',    short: '1-in-20, today',
          chance: '5% chance in any year', url: GEONB_IMG + '/Flood/HighRisk_2010_Surface_2025/ImageServer', color: [59, 130, 246] },
        { key: 'f100now', label: '1-in-100 year flood, today',   short: '1-in-100, today',
          chance: '1% chance in any year', url: GEONB_IMG + '/Flood/LowRisk_2010_Surface_2025/ImageServer', color: [96, 165, 250] },
        { key: 'f20cc',   label: '1-in-20 year flood, year 2100', short: '1-in-20, 2100',
          chance: '5% chance in any year, with climate change', url: GEONB_IMG + '/Flood/HighRisk_2100_Surface_2025/ImageServer', color: [37, 99, 235] },
        { key: 'f100cc',  label: '1-in-100 year flood, year 2100', short: '1-in-100, 2100',
          chance: '1% chance in any year, with climate change', url: GEONB_IMG + '/Flood/LowRisk_2100_Surface_2025/ImageServer', color: [147, 197, 253] }
    ];

    // Wetland classes in the GeoNB wetland layer (WC field)
    const WETLAND_CLASSES = {
        AB: 'Aquatic bed', BO: 'Bog', FE: 'Fen', FM: 'Freshwater marsh',
        FW: 'Forested wetland', PE: 'Peatland', SB: 'Shrub wetland'
    };

    // ---- Units and limits ----
    const HA_TO_ACRES = 2.4710538;
    const M_TO_FT = 3.2808399;

    // Work within 30 m of a wetland usually needs a provincial
    // Watercourse and Wetland Alteration (WAWA) permit.
    const WETLAND_BUFFER_M = 30;
    // How far around the parcel to look for the nearest wetland
    const WETLAND_SEARCH_M = 500;

    // Raster statistics: keep requests near a million pixels or less.
    // Above that the pixel size grows from the DEM's native 1 m.
    const MAX_STAT_PIXELS = 1e6;

    return {
        URLS, FLOOD, WETLAND_CLASSES, HA_TO_ACRES, M_TO_FT,
        WETLAND_BUFFER_M, WETLAND_SEARCH_M, MAX_STAT_PIXELS
    };
})();
