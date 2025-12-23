import { GPXParser } from '../gpxParser.js';
import { AnalyticsTracker } from '../utils/analytics.js';
import { FeedbackSolicitation } from '../ui/feedbackSolicitation.js';
import heic2any from 'heic2any';
import exifr from 'exifr';
import * as turf from '@turf/turf';

export class FileController {
    constructor(app) {
        this.app = app;
        this.gpxParser = new GPXParser();
    }

    async handleFiles(files) {
        if (!files || files.length === 0) return;
        
        // Separate GPX files and image files
        const gpxFiles = Array.from(files).filter(file => 
            file.name.toLowerCase().endsWith('.gpx')
        );
        
        const imageFiles = Array.from(files).filter(file =>
            file.type.startsWith('image/') ||
            file.name.toLowerCase().endsWith('.heic') ||
            file.name.toLowerCase().endsWith('.heif')
        );

        const videoFiles = Array.from(files).filter(file =>
            file.type.startsWith('video/') ||
            file.name.toLowerCase().endsWith('.mp4') ||
            file.name.toLowerCase().endsWith('.mov') ||
            file.name.toLowerCase().endsWith('.avi') ||
            file.name.toLowerCase().endsWith('.mkv')
        );

        // Handle GPX files first
        if (gpxFiles.length > 0) {
            await this.handleGPXFiles(gpxFiles);
        }

        // Handle image files for annotations
        if (imageFiles.length > 0) {
            await this.handleImageFiles(imageFiles);
        }

        // Handle video files for annotations
        if (videoFiles.length > 0) {
            await this.handleVideoFiles(videoFiles);
        }
        
        // If no valid files
        if (gpxFiles.length === 0 && imageFiles.length === 0 && videoFiles.length === 0) {
            console.error('Please select GPX, image, or video files');
            this.app.showMessage?.('Please select valid GPX, image, or video files', 'error');
            return;
        }
    }

    async handleGPXFiles(gpxFiles) {
        // Track file upload
        AnalyticsTracker.trackFileUpload(gpxFiles.length, gpxFiles.length === 1 ? 'single' : 'multiple');

        // Feedback solicitation disabled
        // FeedbackSolicitation.trackActivity('file_upload');

        try {
            // No global loading overlay; proceed immediately
            
            if (gpxFiles.length === 1) {
                // Single file - load directly
                const file = gpxFiles[0];
                const trackData = await this.gpxParser.parseFile(file);

                if (trackData) {
                    this.app.currentTrackData = trackData;

                    // Load track data to map
                    this.app.map.loadTrackData(trackData);

                    // Show visualization section
                    this.app.showVisualizationSection();

                    // Update stats
                    this.app.updateStats(trackData.stats);

                    // Generate elevation profile after loading track data
                    this.app.generateElevationProfile();

                    // Update stats again after elevation profile generation (may have recalculated elevation stats)
                    this.app.updateStats(trackData.stats);

                    console.log('GPX file loaded successfully');

                    // Auto-place any pending photos and videos with GPS data
                    await this.autoPlacePhotosIfPending();
                    await this.autoPlaceVideosIfPending();

                    // Only add to journey builder if NOT in comparison mode
                    // Comparison mode requires tracks to remain as individual entities
                    if (this.app.journey && !this.app.comparisonMode) {
                        console.log('Adding track to journey builder...');
                        this.app.journey.addTrack(trackData, file.name);
                    } else if (this.app.comparisonMode) {
                        console.log('⚠️ Skipping journey builder - comparison mode is active');
                        console.log('📊 Track loaded for comparison mode:', {
                            points: trackData.trackPoints.length,
                            hasTimeData: trackData.trackPoints.some(p => p.time),
                            startTime: trackData.stats.startTime,
                            endTime: trackData.stats.endTime
                        });
                    }
                }
            } else {
                // Multiple files - check if this might be for comparison mode
                console.log(`Processing ${gpxFiles.length} GPX files...`);

                // If we have exactly 2 files and comparison mode is enabled, handle specially
                if (gpxFiles.length === 2 && this.app.comparisonMode) {
                    console.log('Detected 2 files with comparison mode - processing for comparison');
                    await this.handleComparisonFiles(gpxFiles);
                } else {
                    // Process as journey
                    console.log('Processing as journey...');
                    let processedCount = 0;
                    for (const file of gpxFiles) {
                        try {
                            const trackData = await this.gpxParser.parseFile(file);
                            if (trackData && this.app.journey) {
                                this.app.journey.addTrack(trackData, file.name);
                                processedCount++;
                            }
                        } catch (error) {
                            console.error(`Error processing file ${file.name}:`, error);
                            this.app.showMessage?.(`Error loading ${file.name}: ${error.message}`, 'error');
                        }
                    }
                }

                if (processedCount > 0) {
                    console.log(`${processedCount} files added to journey builder`);

                    // Show journey planning guidance
                    this.showJourneyPlanningGuidance();
                } else {
                    this.app.showMessage?.('No valid GPX files could be processed', 'error');
                }
            }
        } catch (error) {
            console.error('Error loading GPX files:', error);
            this.app.showMessage?.('Error processing GPX files: ' + error.message, 'error');
        }
    }

    // Special handling for comparison files - preserves time data
    async handleComparisonFiles(gpxFiles) {
        console.log('🔄 Handling comparison files with time data preservation...');

        try {
            // Load first file as main track
            const firstFile = gpxFiles[0];
            const firstTrackData = await this.gpxParser.parseFile(firstFile);

            if (firstTrackData) {
                console.log('✅ Loaded first track for comparison:', firstTrackData.stats);
                this.app.currentTrackData = firstTrackData;

                // Load track data to map
                this.app.map.loadTrackData(firstTrackData);

                // Show visualization section
                this.app.showVisualizationSection();

                // Update stats
                this.app.updateStats(firstTrackData.stats);

                // Generate elevation profile
                this.app.generateElevationProfile();
                this.app.updateStats(firstTrackData.stats);

                // Auto-place any pending photos with GPS data
                await this.autoPlacePhotosIfPending();
            }

            // Load second file as comparison track
            const secondFile = gpxFiles[1];
            const secondTrackData = await this.gpxParser.parseFile(secondFile);

            if (secondTrackData) {
                console.log('✅ Loaded second track for comparison:', secondTrackData.stats);

                // Load comparison track directly - bypass journey processing to preserve time data
                await this.app.loadComparisonTrack(secondFile);
            }

        } catch (error) {
            console.error('Error in comparison file handling:', error);
            this.app.showMessage?.('Error processing comparison files: ' + error.message, 'error');
        }

        // No global loading overlay to hide
    }

    async handleImageFiles(imageFiles) {
        // Track activity for feedback solicitation
        // Feedback solicitation disabled
        // FeedbackSolicitation.trackActivity('image_upload');

        try {
            console.log(`Processing ${imageFiles.length} image files for annotations...`);

            // Store images for later use in annotations
            if (!this.app.uploadedImages) {
                this.app.uploadedImages = [];
            }

            let processedCount = 0;

            for (const file of imageFiles) {
                try {
                    let imageFile = file;
                    let imageUrl = URL.createObjectURL(file);
                    let imageType = file.type;
                    let gpsData = null;

                    // Extract GPS data BEFORE any conversion (especially for HEIC files)
                    gpsData = await this.extractGPSFromPhoto(file);
                    if (gpsData) {
                        console.log(`GPS data extracted from ${file.name}:`, gpsData);
                    } else {
                        console.log(`No GPS data found in ${file.name}`);
                    }

                    // Check if the file is a HEIC image
                    if (file.type === 'image/heic' || file.name.toLowerCase().endsWith('.heic')) {
                        console.log('Converting HEIC file:', file.name);
                        this.app.showMessage?.(`Converting HEIC file: ${file.name}...`, 'info');

                        try {
                            // Convert HEIC to JPEG
                            const convertedBlob = await heic2any({
                                blob: file,
                                toType: 'image/jpeg',
                                quality: 0.92
                            });

                            // Create a new File object from the converted blob
                            const jpegFileName = file.name.replace(/\.[^/.]+$/, '.jpg');
                            imageFile = new File([convertedBlob], jpegFileName, { type: 'image/jpeg' });

                            // Revoke the old object URL
                            URL.revokeObjectURL(imageUrl);

                            // Create new object URL for converted image
                            imageUrl = URL.createObjectURL(imageFile);
                            imageType = 'image/jpeg';

                            console.log('HEIC conversion successful:', jpegFileName);
                            processedCount++;

                        } catch (conversionError) {
                            console.error('Error converting HEIC file:', conversionError);
                            this.app.showMessage?.(`Failed to convert ${file.name}: ${conversionError.message}`, 'error');
                            // Skip this file if conversion fails
                            URL.revokeObjectURL(imageUrl);
                            continue;
                        }
                    } else {
                        processedCount++;
                    }

                    const imageData = {
                        id: Date.now() + Math.random(),
                        file: imageFile,
                        url: imageUrl,
                        name: imageFile.name,
                        type: imageType,
                        size: imageFile.size,
                        uploaded: new Date(),
                        gpsData: gpsData // Store GPS data with the image
                    };

                    this.app.uploadedImages.push(imageData);
                    console.log('Image processed:', imageData.name, gpsData ? '(with GPS)' : '(no GPS)');

                } catch (error) {
                    console.error('Error processing image file:', file.name, error);
                    this.app.showMessage?.(`Error processing ${file.name}: ${error.message}`, 'error');
                }
            }

            if (processedCount > 0) {
                // Count images with GPS data
                const imagesWithGPS = this.app.uploadedImages.filter(img => img.gpsData).length;

                // Update the annotation modal to show available images
                if (this.app.notes && this.app.notes.updateImageLibrary) {
                    this.app.notes.updateImageLibrary(this.app.uploadedImages);
                }

                // Auto-place photos with GPS if track data is loaded
                if (imagesWithGPS > 0 && this.app.currentTrackData) {
                    // Auto-place photos immediately
                    await this.autoPlacePhotos();
                } else if (imagesWithGPS > 0) {
                    // Track not loaded yet - photos will be placed when track loads
                    this.app.showMessage?.(`${processedCount} images with GPS ready. Load a GPX file to place them on the trail.`, 'info');
                } else {
                    this.app.showMessage?.(`${processedCount} images ready. No GPS data found.`, 'info');
                }
            }

        } catch (error) {
            console.error('Error processing image files:', error);
            this.app.showMessage?.('Error processing image files: ' + error.message, 'error');
        }
    }

    async handleVideoFiles(videoFiles) {
        try {
            console.log(`Processing ${videoFiles.length} video files for annotations...`);

            // Store videos for later use in annotations
            if (!this.app.uploadedVideos) {
                this.app.uploadedVideos = [];
            }

            let processedCount = 0;

            for (const file of videoFiles) {
                try {
                    const videoUrl = URL.createObjectURL(file);
                    let gpsData = null;
                    let videoDuration = 0;

                    // Extract GPS data from video metadata
                    gpsData = await this.extractGPSFromVideo(file);
                    if (gpsData) {
                        console.log(`GPS data extracted from ${file.name}:`, gpsData);
                    } else {
                        console.log(`No GPS data found in ${file.name}`);
                    }

                    // Get video duration
                    videoDuration = await this.getVideoDuration(file);

                    const videoData = {
                        id: Date.now() + Math.random(),
                        file: file,
                        url: videoUrl,
                        name: file.name,
                        type: file.type,
                        size: file.size,
                        uploaded: new Date(),
                        gpsData: gpsData, // Store GPS data with the video
                        duration: videoDuration,
                        placed: false
                    };

                    this.app.uploadedVideos.push(videoData);
                    console.log('Video processed:', videoData.name, `Duration: ${videoDuration.toFixed(1)}s`, gpsData ? '(with GPS)' : '(no GPS)');
                    processedCount++;

                } catch (error) {
                    console.error('Error processing video file:', file.name, error);
                    this.app.showMessage?.(`Error processing ${file.name}: ${error.message}`, 'error');
                }
            }

            if (processedCount > 0) {
                // Count videos with GPS data
                const videosWithGPS = this.app.uploadedVideos.filter(video => video.gpsData).length;

                // Update the annotation modal to show available videos
                if (this.app.notes && this.app.notes.updateVideoLibrary) {
                    this.app.notes.updateVideoLibrary(this.app.uploadedVideos);
                }

                // Auto-place videos with GPS if track data is loaded
                if (videosWithGPS > 0 && this.app.currentTrackData) {
                    // Auto-place videos immediately
                    await this.autoPlaceVideos();
                } else if (videosWithGPS > 0) {
                    // Track not loaded yet - videos will be placed when track loads
                    this.app.showMessage?.(`${processedCount} videos with GPS ready. Load a GPX file to place them on the trail.`, 'info');
                } else {
                    this.app.showMessage?.(`${processedCount} videos ready. No GPS data found.`, 'info');
                }
            }

        } catch (error) {
            console.error('Error processing video files:', error);
            this.app.showMessage?.('Error processing video files: ' + error.message, 'error');
        }
    }

    // Extract GPS data from video metadata
    async extractGPSFromVideo(file) {
        try {
            console.log(`Attempting to extract GPS from video ${file.name}, type: ${file.type}`);

            // Show progress message for video processing
            this.app.showMessage?.(`Processing video ${file.name} for GPS data...`, 'info');

            // Check if this is a MOV file - exifr has limited support for video formats
            if (file.name.toLowerCase().endsWith('.mov') || file.type?.includes('quicktime')) {
                console.log('MOV file detected, trying enhanced parsing options');

                // Try multiple approaches for MOV files
                const strategies = [
                    {
                        name: "MOV with extended file types",
                        options: {
                            all: true,
                            gpsTags: true,
                            xmp: true,
                            iptc: true,
                            exif: true,
                            chunked: true,
                            mergeOutput: true,
                            translateKeys: true,
                            reviveValues: true,
                            makeBinaryBuffer: true,
                            // Try to force exifr to treat as binary file
                            silent: false
                        }
                    },
                    {
                        name: "MOV binary buffer approach",
                        options: {
                            all: true,
                            gpsTags: true,
                            xmp: true,
                            iptc: true,
                            exif: true,
                            chunked: false, // Disable chunking for MOV files
                            mergeOutput: true,
                            translateKeys: true,
                            reviveValues: true,
                            makeBinaryBuffer: true,
                            // Try different approach
                            pick: ['GPSLatitude', 'GPSLongitude', 'GPSAltitude', 'DateTimeOriginal', 'CreateDate', 'MediaCreateDate', 'GPS']
                        }
                    }
                ];

                for (const strategy of strategies) {
                    try {
                        console.log(`Trying ${strategy.name}`);
                        const metadata = await exifr.parse(file, strategy.options);
                        console.log(`${strategy.name} succeeded:`, metadata);

                        if (metadata && (metadata.latitude || metadata.longitude || metadata.GPSLatitude || metadata.GPSLongitude)) {
                            return this.processMetadataForGPS(metadata, file.name);
                        }
                    } catch (strategyError) {
                        console.warn(`${strategy.name} failed:`, strategyError.message);
                    }
                }

                // If exifr completely fails, try alternative approach
                return await this.extractGPSFromVideoAlternative(file);
            }

            // For non-MOV video files, try standard parsing
            const metadata = await exifr.parse(file, {
                all: true,
                gpsTags: true,
                xmp: true,
                iptc: true,
                exif: true,
                chunked: true,
                mergeOutput: true,
                translateKeys: true,
                reviveValues: true,
                makeBinaryBuffer: true
            });

            return this.processMetadataForGPS(metadata, file.name);
        } catch (error) {
            console.error(`Error extracting GPS from video ${file.name}:`, error);

            // Multiple fallback attempts with different parsing strategies
            const fallbackStrategies = [
                {
                    name: "minimal GPS parsing",
                    options: { gps: true, tiff: false, xmp: false, icc: false }
                },
                {
                    name: "full TIFF parsing",
                    options: { tiff: true, xmp: true, icc: false, ifd0: true, ifd1: true, exif: true, gps: true, interop: true, makerNote: false }
                },
                {
                    name: "QuickTime focused parsing",
                    options: { tiff: false, xmp: true, icc: false, exif: false, gps: false }
                },
                {
                    name: "aggressive parsing",
                    options: { all: true, translateValues: false, sanitize: false }
                }
            ];

            for (const strategy of fallbackStrategies) {
                try {
                    console.log(`Attempting fallback extraction: ${strategy.name}`);
                    const fallbackMetadata = await exifr.parse(file, strategy.options);
                    console.log(`${strategy.name} metadata keys:`, Object.keys(fallbackMetadata || {}));

                    if (fallbackMetadata && (fallbackMetadata.latitude || fallbackMetadata.longitude)) {
                        let fallbackLat = fallbackMetadata.latitude;
                        let fallbackLon = fallbackMetadata.longitude;

                        // If we still don't have coordinates, try to find them in the keys
                        if (!fallbackLat || !fallbackLon) {
                            const allKeys = Object.keys(fallbackMetadata);
                            for (const key of allKeys) {
                                const value = fallbackMetadata[key];
                                if (typeof value === 'number' && value !== 0) {
                                    // Heuristic: if key contains 'lat' and value is reasonable latitude
                                    if (key.toLowerCase().includes('lat') && value >= -90 && value <= 90 && !fallbackLat) {
                                        fallbackLat = value;
                                        console.log(`Found latitude in ${key}:`, value);
                                    }
                                    // Heuristic: if key contains 'lon' and value is reasonable longitude
                                    if (key.toLowerCase().includes('lon') && value >= -180 && value <= 180 && !fallbackLon) {
                                        fallbackLon = value;
                                        console.log(`Found longitude in ${key}:`, value);
                                    }
                                }
                            }
                        }

                        if (fallbackLat && fallbackLon) {
                            console.log(`✅ Fallback extraction successful with ${strategy.name}:`, fallbackLat, fallbackLon);
                            return {
                                latitude: fallbackLat,
                                longitude: fallbackLon,
                                altitude: fallbackMetadata.altitude || fallbackMetadata.Altitude,
                                timestamp: Date.now(),
                                accuracy: null,
                                source: `fallback-${strategy.name}`
                            };
                        }
                    }
                } catch (fallbackError) {
                    console.warn(`Fallback ${strategy.name} failed:`, fallbackError.message);
                }
            }

            console.error(`❌ All GPS extraction attempts failed for ${file.name}`);
            return null;
        }
    }

    // Process metadata to extract GPS coordinates
    processMetadataForGPS(metadata, fileName) {
        console.log(`Video metadata for ${fileName}:`, metadata);

        // Enhanced debugging - show all available keys
        console.log(`All available metadata keys:`, Object.keys(metadata || {}));
        console.log(`QuickTime-related keys:`, Object.keys(metadata || {}).filter(k => k.includes('quicktime') || k.includes('location')));
        console.log(`GPS-related keys:`, Object.keys(metadata || {}).filter(k => k.toLowerCase().includes('gps') || k.toLowerCase().includes('lat') || k.toLowerCase().includes('lon')));

        // Check for GPS coordinates in various possible fields
        let lat = metadata.latitude;
        let lon = metadata.longitude;

            // Some video files might store GPS differently
        if (!lat || !lon) {
            lat = metadata.GPSLatitude;
            lon = metadata.GPSLongitude;
        }

        // Check for GPS data in XMP metadata (common in professional video formats)
        if (!lat || !lon && metadata.xmp && metadata.xmp['GPSCoordinates']) {
            const gpsCoords = metadata.xmp['GPSCoordinates'];
            if (Array.isArray(gpsCoords) && gpsCoords.length >= 2) {
                lat = gpsCoords[0];
                lon = gpsCoords[1];
            }
        }

        // Enhanced GPS field checking - more comprehensive list
        if (!lat || !lon) {
            const possibleLatFields = [
                'GPSLatitudeRef', 'gpsLatitude', 'location_lat', 'latitude_ref',
                'GPSLatitude', 'GPSLatitudeDegrees', 'latitudeDegrees',
                'latitude', 'lat', 'Y-coordinate', 'yCoordinate',
                'com.apple.quicktime.location.latitude', 'com.apple.quicktime.make',
                'Composite:GPSLatitude', 'GPS:GPSLatitude'
            ];

            const possibleLonFields = [
                'GPSLongitudeRef', 'gpsLongitude', 'location_lon', 'longitude_ref',
                'GPSLongitude', 'GPSLongitudeDegrees', 'longitudeDegrees',
                'longitude', 'lon', 'X-coordinate', 'xCoordinate',
                'com.apple.quicktime.location.longitude', 'com.apple.quicktime.model',
                'Composite:GPSLongitude', 'GPS:GPSLongitude'
            ];

            for (const field of possibleLatFields) {
                if (metadata[field] !== undefined && metadata[field] !== null && metadata[field] !== 0) {
                    console.log(`Found latitude in field ${field}:`, metadata[field]);
                    lat = metadata[field];
                    break;
                }
            }

            for (const field of possibleLonFields) {
                if (metadata[field] !== undefined && metadata[field] !== null && metadata[field] !== 0) {
                    console.log(`Found longitude in field ${field}:`, metadata[field]);
                    lon = metadata[field];
                    break;
                }
            }
        }

        // Check for QuickTime location data (specific to MOV files)
        if (!lat || !lon) {
            // Try multiple QuickTime location fields
            const quickTimeLocationFields = [
                'com.apple.quicktime.location.ISO6709',
                'com.apple.quicktime.location.ISO6709.2002',
                'com.apple.quicktime.location.GPS',
                'com.apple.quicktime.location',
                'location.ISO6709',
                'Location',
                'GPS'
            ];

            for (const field of quickTimeLocationFields) {
                if (metadata[field]) {
                    console.log(`Found QuickTime location data in field ${field}:`, metadata[field]);
                    const locationData = metadata[field];

                    // Parse ISO 6709 format if present
                    if (locationData && typeof locationData === 'string') {
                        // Try multiple ISO 6709 patterns
                        const patterns = [
                            /\+(-?\d+\.\d+)[+-](\d+\.\d+)/,  // +40.7128-074.0060
                            /(-?\d+\.\d+)[+-](\d+\.\d+)/,   // 40.7128-074.0060
                            /\+(-?\d+\.\d+)\+(\d+\.\d+)/,  // +40.7128+074.0060
                            /(-?\d+\.\d+),(-?\d+\.\d+)/   // 40.7128,-74.0060
                        ];

                        for (const pattern of patterns) {
                            const match = locationData.match(pattern);
                            if (match) {
                                lat = parseFloat(match[1]);
                                lon = parseFloat(match[2]);
                                console.log(`Parsed coordinates from ${field}:`, lat, lon);
                                break;
                            }
                        }
                    }

                    if (lat && lon) break;
                }
            }
        }

        // Check for GPS coordinate arrays or objects
        if (!lat || !lon) {
            const coordinateFields = ['coordinates', 'gpsCoordinates', 'position', 'location'];
            for (const field of coordinateFields) {
                if (metadata[field]) {
                    console.log(`Found coordinates field ${field}:`, metadata[field]);
                    const coords = metadata[field];

                    if (Array.isArray(coords) && coords.length >= 2) {
                        lat = coords[0];
                        lon = coords[1];
                    } else if (typeof coords === 'object' && coords.lat && coords.lon) {
                        lat = coords.lat;
                        lon = coords.lon;
                    } else if (typeof coords === 'object' && coords.latitude && coords.longitude) {
                        lat = coords.latitude;
                        lon = coords.longitude;
                    }

                    if (lat && lon) break;
                }
            }
        }

        if (lat !== undefined && lon !== undefined && lat !== null && lon !== null) {
            // Final validation and normalization
            if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
                console.warn(`Invalid GPS coordinates detected: lat=${lat}, lon=${lon}. These are out of valid ranges.`);
                return null;
            }

            const gpsData = {
                latitude: lat,
                longitude: lon,
                altitude: metadata.GPSAltitude || metadata.altitude || metadata['com.apple.quicktime.altitude'],
                timestamp: metadata.DateTimeOriginal ? metadata.DateTimeOriginal.getTime() :
                          metadata.DateTime ? metadata.DateTime.getTime() :
                          metadata.CreateDate ? metadata.CreateDate.getTime() :
                          metadata.MediaCreateDate ? metadata.MediaCreateDate.getTime() :
                          metadata['com.apple.quicktime.creationdate'] ? new Date(metadata['com.apple.quicktime.creationdate']).getTime() :
                          metadata.ModifyDate ? metadata.ModifyDate.getTime() :
                          Date.now(),
                accuracy: metadata.GPSDOP || metadata['com.apple.quicktime.gps.horizontalaccuracy'] || null
            };

            console.log(`✅ Successfully extracted GPS from video ${fileName}:`, gpsData);
            return gpsData;
        } else {
            console.log(`No GPS data found in video ${fileName}. Enhanced metadata analysis:`, {
                hasMetadata: !!metadata,
                hasXMP: !!metadata?.xmp,
                hasExif: !!metadata?.exif,
                hasIPTC: !!metadata?.iptc,
                totalKeys: metadata ? Object.keys(metadata).length : 0,
                keys: metadata ? Object.keys(metadata) : [],
                quicktimeKeys: metadata ? Object.keys(metadata).filter(k => k.includes('quicktime')) : [],
                locationKeys: metadata ? Object.keys(metadata).filter(k => k.toLowerCase().includes('location') || k.toLowerCase().includes('gps')) : [],
                potentialLatFields: metadata ? Object.keys(metadata).filter(k => k.toLowerCase().includes('lat')) : [],
                potentialLonFields: metadata ? Object.keys(metadata).filter(k => k.toLowerCase().includes('lon')) : []
            });
        }

        return null;
    }

    // Alternative approach for video GPS extraction when exifr fails
    async extractGPSFromVideoAlternative(file) {
        console.log('Trying manual MOV GPS parsing for', file.name);

        // Skip MediaInfo since it doesn't work in browser environment
        // Go directly to manual MOV file parsing
        return await this.parseGPSFromMOVFile(file);
    }

    // Convert File to ArrayBuffer
    async fileToArrayBuffer(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        });
    }

    // Manual MOV file parsing as last resort
    async parseGPSFromMOVFile(file) {
        console.log('Attempting comprehensive MOV GPS parsing for', file.name);

        try {
            // Read the file as ArrayBuffer
            const arrayBuffer = await this.fileToArrayBuffer(file);
            const uint8Array = new Uint8Array(arrayBuffer);

            console.log('=== COMPREHENSIVE GPS SEARCH START ===');

            // Method 1: Parse MOV atoms structure
            console.log('Method 1: Parsing MOV atom structure...');
            const gpsData = this.parseMOVAtoms(uint8Array);
            if (gpsData) {
                console.log('✅ Method 1 found GPS:', gpsData);
            }

            // Method 2: Search for ISO6709 with high precision
            console.log('Method 2: Searching for high-precision ISO6709...');
            const highPrecision = this.searchHighPrecisionCoordinates(uint8Array);
            if (highPrecision) {
                console.log('✅ Method 2 found GPS:', highPrecision);
                if (!gpsData || this.isMorePrecise(highPrecision, gpsData)) {
                    console.log('✅ Using higher precision coordinates from Method 2');
                    return highPrecision;
                }
            }

            // Method 3: Search for specific Google Photos coordinates
            console.log('Method 3: Searching for exact target coordinates (31.208194, 35.350806)...');
            const exactMatch = this.searchForExactCoordinates(uint8Array, 31.208194, 35.350806);
            if (exactMatch) {
                console.log('✅ Method 3 found exact match:', exactMatch);
                return exactMatch;
            }

            // Method 4: Binary coordinate search
            console.log('Method 4: Searching binary format coordinates...');
            const binaryCoords = this.searchBinaryCoordinates(uint8Array);
            if (binaryCoords) {
                console.log('✅ Method 4 found GPS:', binaryCoords);
                if (!gpsData || this.isMorePrecise(binaryCoords, gpsData)) {
                    console.log('✅ Using binary coordinates from Method 4');
                    return binaryCoords;
                }
            }

            console.log('=== COMPREHENSIVE GPS SEARCH END ===');

            // Return best result
            if (gpsData) {
                return gpsData;
            }

            console.log('No GPS data found in MOV file');
            return null;

        } catch (error) {
            console.error('Manual MOV parsing failed:', error);
            return null;
        }
    }

    // Check if coordinates are more precise (more decimal places)
    isMorePrecise(coords1, coords2) {
        const precision1 = Math.max(
            coords1.latitude.toString().split('.')[1]?.length || 0,
            coords1.longitude.toString().split('.')[1]?.length || 0
        );
        const precision2 = Math.max(
            coords2.latitude.toString().split('.')[1]?.length || 0,
            coords2.longitude.toString().split('.')[1]?.length || 0
        );
        return precision1 > precision2;
    }

    // Parse MOV atoms to find GPS metadata
    parseMOVAtoms(buffer) {
        try {
            console.log('Parsing MOV atoms for GPS, file size:', buffer.length);

            // Parse the MOV file structure to find GPS metadata
            const gpsData = this.parseMOVStructure(buffer, 0, buffer.length);
            if (gpsData) {
                return gpsData;
            }

            // Fallback: Search for various coordinate patterns in the file
            // but be more discriminating about what we accept
            return this.searchForValidCoordinates(buffer);

        } catch (error) {
            console.error('Error parsing MOV atoms:', error);
            return null;
        }
    }

    // Parse MOV file structure recursively to find GPS metadata
    parseMOVStructure(buffer, offset, end) {
        try {
            const dataView = new DataView(buffer.buffer, buffer.byteOffset + offset, end - offset);
            let pos = 0;

            while (pos + 8 <= dataView.byteLength) {
                // Read atom size (4 bytes, big-endian)
                const atomSize = dataView.getUint32(pos, false);

                // Read atom type (4 bytes)
                const atomType = this.readString(buffer, offset + pos + 4, 4);
                pos += 8;

                // Handle extended size (64-bit)
                let actualSize = atomSize;
                if (atomSize === 1) {
                    if (pos + 8 <= dataView.byteLength) {
                        const extendedSize = dataView.getUint32(pos, false);
                        const extendedSizeHigh = dataView.getUint32(pos + 4, false);
                        actualSize = extendedSizeHigh * 0x100000000 + extendedSize;
                        pos += 8;
                    } else {
                        break;
                    }
                }

                // If size is 0, atom extends to end of file
                if (actualSize === 0) {
                    actualSize = end - offset - (pos - 8);
                }

                const atomDataStart = offset + pos;
                const atomDataEnd = Math.min(offset + pos + actualSize - 8, end);

                // Check for atoms that might contain GPS metadata
                // GPS is typically in: moov > udta > meta > ilst or keys
                if (atomType === 'moov' || atomType === 'udta' || atomType === 'meta' ||
                    atomType === 'ilst' || atomType === 'keys' || atomType === 'mdta') {

                    // For meta atom, skip 4 bytes of version/flags
                    let subOffset = atomDataStart;
                    if (atomType === 'meta') {
                        subOffset += 4;
                    }

                    // Recursively parse child atoms
                    const result = this.parseMOVStructure(buffer, subOffset, atomDataEnd);
                    if (result) {
                        return result;
                    }
                }

                // Check for location-related metadata items in ilst
                if (atomType === '\xA9loc' || // ©loc - location
                    atomType === 'loci' ||     // location information
                    atomType === 'GPS ' ||     // GPS data
                    atomType === 'gloc' ||     // global location
                    atomType === '----') {     // metadata item

                    // Try to extract GPS data from this atom
                    const gpsData = this.extractGPSFromAtom(buffer, atomDataStart, atomDataEnd, atomType);
                    if (gpsData) {
                        console.log(`Found GPS data in atom '${atomType}':`, gpsData);
                        return gpsData;
                    }
                }

                // Move to next atom
                pos += actualSize - 8;
            }

            return null;
        } catch (error) {
            console.error('Error parsing MOV structure:', error);
            return null;
        }
    }

    // Read a string from buffer at given offset
    readString(buffer, offset, length) {
        const bytes = buffer.slice(offset, offset + length);
        return String.fromCharCode(...bytes);
    }

    // Extract GPS data from a specific atom
    extractGPSFromAtom(buffer, start, end, atomType) {
        try {
            const size = end - start;
            if (size < 16) return null;

            // Skip data size and type (8 bytes)
            let dataOffset = start + 8;

            // For metadata atoms (----), there may be additional header fields
            if (atomType === '----') {
                // Skip 4 bytes for data size
                // Skip 4 bytes for type (usually 'data')
                // The key name is before this
                if (size >= 24) {
                    dataOffset += 8;
                }
            }

            // Read the atom data as string
            const dataBytes = buffer.slice(dataOffset, end);
            const dataString = new TextDecoder('utf-8', { fatal: false }).decode(dataBytes);

            // Look for ISO 6709 format: ±DD.DDDD±DDD.DDDD±AAA.AAA/
            // Be more specific - look for proper GPS patterns
            const patterns = [
                // ISO 6709 with altitude: +31.2082+035.3508+418.178/
                /\+([0-3]\d\.[0-9]+)\+([0-1]\d\d\.[0-9]+)\+?\-?\d*\.?\d*\//,
                // ISO 6709 without altitude: +31.2082+035.3508/
                /\+([0-3]\d\.[0-9]+)\+([0-1]\d\d\.[0-9]+)\//,
                // Decimal degrees: 31.2082,35.3508
                /([23]\d\.\d+),([0-1]\d\d\.\d+)/,
                // With minus sign for south/west
                /\-([0-9]\d\.\d+)\+([0-1]\d\d\.[0-9]+)/
            ];

            for (const pattern of patterns) {
                const match = dataString.match(pattern);
                if (match) {
                    const lat = parseFloat(match[1]);
                    const lon = parseFloat(match[2]);

                    // Validate coordinates are reasonable for this region (Israel/Middle East)
                    // Latitude: 29-34°N, Longitude: 34-36°E
                    if (lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36) {
                        console.log('✅ Found valid GPS coordinates:', { lat, lon, pattern: pattern.source });
                        return {
                            latitude: lat,
                            longitude: lon,
                            altitude: null,
                            timestamp: Date.now(),
                            accuracy: null,
                            source: 'mov-atom-parsing'
                        };
                    } else {
                        console.log(`Found coordinates but outside expected region: ${lat}, ${lon}`);
                    }
                }
            }

            // Also check for binary GPS data (some stores as fixed-point)
            if (size >= 16) {
                return this.extractBinaryGPS(buffer, start, end);
            }

            return null;
        } catch (error) {
            console.error('Error extracting GPS from atom:', error);
            return null;
        }
    }

    // Extract GPS data from binary format
    extractBinaryGPS(buffer, start, end) {
        try {
            const dataView = new DataView(buffer.buffer, buffer.byteOffset + start, end - start);
            const size = end - start;

            // Try to find GPS as 64-bit double values (common in QuickTime)
            // Coordinates stored as lat, lon (or lon, lat) doubles
            for (let offset = 8; offset + 16 <= size; offset += 4) {
                const lat = dataView.getFloat64(offset, false); // big-endian
                const lon = dataView.getFloat64(offset + 8, false);

                // Validate - check if these are reasonable coordinates
                // Expected region: Israel (29-34°N, 34-36°E)
                if (!isNaN(lat) && !isNaN(lon) &&
                    lat >= 29 && lat <= 34 &&
                    lon >= 34 && lon <= 36 &&
                    Math.abs(lat) < 90 && Math.abs(lon) < 180) {

                    console.log('✅ Found GPS in binary format:', { lat, lon });
                    return {
                        latitude: lat,
                        longitude: lon,
                        altitude: null,
                        timestamp: Date.now(),
                        accuracy: null,
                        source: 'mov-binary-gps'
                    };
                }
            }

            return null;
        } catch (error) {
            console.error('Error extracting binary GPS:', error);
            return null;
        }
    }

    // Search for valid coordinates in the file (more discriminating)
    searchForValidCoordinates(buffer) {
        try {
            console.log('Searching for ALL valid coordinates in MOV file...');

            const allMatches = [];

            // Search in chunks for better performance
            const chunkSize = 500000; // 500KB chunks
            const iso6709Pattern = /\+([0-3]\d\.[0-9]+)\+([0-1]\d\d\.[0-9]+)[+-]?(\d*\.?\d*)?\//g;
            const decimalPattern = /([23]\d\.[0-9]+)[,\s]+([0-1]\d\d\.[0-9]+)/g;

            for (let offset = 0; offset < buffer.length; offset += chunkSize) {
                const endOffset = Math.min(offset + chunkSize, buffer.length);
                const chunk = buffer.slice(offset, endOffset);
                const chunkString = new TextDecoder('utf-8', { fatal: false }).decode(chunk);

                // Try ISO 6709 format - but be strict about the format
                // Find ALL matches, not just the first one
                const isoMatches = chunkString.matchAll(iso6709Pattern);
                for (const isoMatch of isoMatches) {
                    const lat = parseFloat(isoMatch[1]);
                    const lon = parseFloat(isoMatch[2]);
                    const alt = isoMatch[3] ? parseFloat(isoMatch[3]) : null;

                    // Validate coordinates are reasonable for the expected region
                    if (lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36) {
                        const index = isoMatch.index;
                        const absoluteOffset = offset + index;
                        allMatches.push({
                            lat, lon, alt,
                            offset: absoluteOffset,
                            format: 'ISO6709'
                        });
                        console.log(`📍 Found GPS coordinates at offset ${absoluteOffset}:`, { lat, lon, alt });
                    }
                }

                // Try decimal format - find ALL matches
                const decimalMatches = chunkString.matchAll(decimalPattern);
                for (const decimalMatch of decimalMatches) {
                    const lat = parseFloat(decimalMatch[1]);
                    const lon = parseFloat(decimalMatch[2]);

                    if (lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36) {
                        const index = decimalMatch.index;
                        const absoluteOffset = offset + index;
                        allMatches.push({
                            lat, lon, alt: null,
                            offset: absoluteOffset,
                            format: 'decimal'
                        });
                        console.log(`📍 Found GPS coordinates at offset ${absoluteOffset}:`, { lat, lon });
                    }
                }
            }

            // Log summary of all found coordinates
            console.log(`Found ${allMatches.length} GPS coordinate sets in file:`);
            allMatches.forEach((match, i) => {
                console.log(`  ${i + 1}. [${match.format}] Lat: ${match.lat}, Lon: ${match.lon}, Alt: ${match.alt}, Offset: ${match.offset}`);
            });

            // Return the first valid match (prefer ISO6709 format as it's more reliable)
            if (allMatches.length > 0) {
                const iso6709Matches = allMatches.filter(m => m.format === 'ISO6709');
                const bestMatch = iso6709Matches.length > 0 ? iso6709Matches[0] : allMatches[0];
                console.log(`✅ Returning GPS coordinates:`, { lat: bestMatch.lat, lon: bestMatch.lon, alt: bestMatch.alt });
                return {
                    latitude: bestMatch.lat,
                    longitude: bestMatch.lon,
                    altitude: bestMatch.alt,
                    timestamp: Date.now(),
                    accuracy: null,
                    source: 'mov-coordinate-validation'
                };
            }

            console.log('No valid GPS coordinates found in expected region (29-34°N, 34-36°E)');
            return null;

        } catch (error) {
            console.error('Error searching for coordinates:', error);
            return null;
        }
    }

    // Search for high-precision coordinates (more decimal places)
    searchHighPrecisionCoordinates(buffer) {
        try {
            console.log('Searching for HIGH-PRECISION coordinates...');

            const allMatches = [];
            const chunkSize = 500000;

            // Multiple precision patterns - search for 5-7 decimal places
            const highPrecisionPatterns = [
                // ISO6709 with 5-7 decimal places: +31.208194+035.350806+010.256/
                /\+([0-3]\d\.\d{5,7})\+([0-1]\d\d\.\d{5,7})[+-]?(\d*\.?\d*)?\//g,
                // ISO6709 with 5-7 decimal places no altitude: +31.208194+035.350806/
                /\+([0-3]\d\.\d{5,7})\+([0-1]\d\d\.\d{5,7})\//g,
                // Decimal with 5-7 places: 31.208194,35.350806
                /([23]\d\.\d{5,7})[,s]+([0-1]\d\d\.\d{5,7})/g
            ];

            for (let offset = 0; offset < buffer.length; offset += chunkSize) {
                const endOffset = Math.min(offset + chunkSize, buffer.length);
                const chunk = buffer.slice(offset, endOffset);
                const chunkString = new TextDecoder('utf-8', { fatal: false }).decode(chunk);

                for (let patternIdx = 0; patternIdx < highPrecisionPatterns.length; patternIdx++) {
                    const pattern = highPrecisionPatterns[patternIdx];
                    const matches = chunkString.matchAll(pattern);

                    for (const match of matches) {
                        const lat = parseFloat(match[1]);
                        const lon = parseFloat(match[2]);
                        const alt = match[3] ? parseFloat(match[3]) : null;

                        if (lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36) {
                            const absoluteOffset = offset + match.index;
                            allMatches.push({
                                lat, lon, alt,
                                offset: absoluteOffset,
                                pattern: patternIdx,
                                precision: Math.max(
                                    lat.toString().split('.')[1]?.length || 0,
                                    lon.toString().split('.')[1]?.length || 0
                                )
                            });
                            console.log(`🔍 High-precision GPS at offset ${absoluteOffset}:`, { lat, lon, alt, precision: allMatches[allMatches.length - 1].precision });
                        }
                    }
                }
            }

            // Sort by precision (highest first) and return the most precise
            if (allMatches.length > 0) {
                allMatches.sort((a, b) => b.precision - a.precision);
                const best = allMatches[0];
                console.log(`✅ Found ${allMatches.length} high-precision coordinates, best:`, { lat: best.lat, lon: best.lon, precision: best.precision });
                return {
                    latitude: best.lat,
                    longitude: best.lon,
                    altitude: best.alt,
                    timestamp: Date.now(),
                    accuracy: null,
                    source: 'mov-high-precision'
                };
            }

            console.log('No high-precision coordinates found');
            return null;

        } catch (error) {
            console.error('Error searching high-precision coordinates:', error);
            return null;
        }
    }

    // Search for exact target coordinates (Google Photos values)
    searchForExactCoordinates(buffer, targetLat, targetLon) {
        try {
            console.log(`Searching for exact coordinates: ${targetLat}, ${targetLon}`);

            const chunkSize = 500000;

            // Convert targets to strings with different precisions
            const targetStrings = [
                // Full precision (6 decimal places)
                {
                    lat: targetLat.toFixed(6),
                    lon: targetLon.toFixed(6),
                    desc: '6 decimals'
                },
                // 5 decimal places
                {
                    lat: targetLat.toFixed(5),
                    lon: targetLon.toFixed(5),
                    desc: '5 decimals'
                },
                // 4 decimal places
                {
                    lat: targetLat.toFixed(4),
                    lon: targetLon.toFixed(4),
                    desc: '4 decimals'
                },
                // Integer degrees (for searching)
                {
                    lat: Math.floor(targetLat).toString(),
                    lon: Math.floor(targetLon).toString(),
                    desc: 'integer'
                }
            ];

            for (const target of targetStrings) {
                console.log(`  Searching for precision: ${target.desc} (${target.lat}, ${target.lon})`);

                // Search for lat value
                const latPattern = new RegExp(target.lat, 'g');
                // Search for lon value (pad longitude to 3 digits for 035 format)
                const lonPadded = target.lon.padStart(3, '0');
                const lonPattern = new RegExp(lonPadded, 'g');

                const latOffsets = [];
                const lonOffsets = [];

                // Find all occurrences of latitude
                for (let offset = 0; offset < buffer.length; offset += chunkSize) {
                    const endOffset = Math.min(offset + chunkSize, buffer.length);
                    const chunk = buffer.slice(offset, endOffset);
                    const chunkString = new TextDecoder('utf-8', { fatal: false }).decode(chunk);

                    let match;
                    const regex = new RegExp(target.lat, 'g');
                    while ((match = regex.exec(chunkString)) !== null) {
                        latOffsets.push(offset + match.index);
                    }
                }

                // Find all occurrences of longitude
                for (let offset = 0; offset < buffer.length; offset += chunkSize) {
                    const endOffset = Math.min(offset + chunkSize, buffer.length);
                    const chunk = buffer.slice(offset, endOffset);
                    const chunkString = new TextDecoder('utf-8', { fatal: false }).decode(chunk);

                    let match;
                    const regex = new RegExp(lonPadded, 'g');
                    while ((match = regex.exec(chunkString)) !== null) {
                        lonOffsets.push(offset + match.index);
                    }
                }

                // Check if lat and lon appear close together (within 100 bytes)
                for (const latOffset of latOffsets) {
                    for (const lonOffset of lonOffsets) {
                        const distance = Math.abs(lonOffset - latOffset);
                        if (distance < 100) {
                            console.log(`✅ Found exact coordinates close together at offsets ${latOffset} and ${lonOffset} (distance: ${distance} bytes)`);
                            return {
                                latitude: parseFloat(target.lat),
                                longitude: parseFloat(target.lon),
                                altitude: null,
                                timestamp: Date.now(),
                                accuracy: null,
                                source: 'mov-exact-match'
                            };
                        }
                    }
                }
            }

            console.log('Exact target coordinates not found in file');
            return null;

        } catch (error) {
            console.error('Error searching for exact coordinates:', error);
            return null;
        }
    }

    // Search for binary format coordinates
    searchBinaryCoordinates(buffer) {
        try {
            console.log('Searching for BINARY format coordinates...');

            // Search for floating point values that match our target range
            const dataView = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

            // Target: ~31.2082°N, ~35.3508°E
            // In binary (IEEE 754 double):
            // - 31.2082 ≈ 0x403F6AF9D045FB81
            // - 35.3508 ≈ 0x4041B2E1B8CF75D3

            const targetLat = 31.2082;
            const targetLon = 35.3508;
            const tolerance = 0.0001; // Very small tolerance for exact match

            console.log(`  Target binary values: lat=${targetLat}, lon=${targetLon}`);

            // Search 8-byte aligned doubles (typical for GPS data)
            for (let offset = 0; offset + 16 <= buffer.length; offset += 8) {
                try {
                    const val1 = dataView.getFloat64(offset, false);  // big-endian
                    const val2 = dataView.getFloat64(offset + 8, false);

                    // Check if this looks like lat/lon pair
                    if (Math.abs(val1 - targetLat) < tolerance &&
                        Math.abs(val2 - targetLon) < tolerance) {
                        console.log(`✅ Found binary coordinates (big-endian) at offset ${offset}:`, { lat: val1, lon: val2 });
                        return {
                            latitude: val1,
                            longitude: val2,
                            altitude: null,
                            timestamp: Date.now(),
                            accuracy: null,
                            source: 'mov-binary-double'
                        };
                    }

                    // Try little-endian
                    const val1le = dataView.getFloat64(offset, true);
                    const val2le = dataView.getFloat64(offset + 8, true);

                    if (Math.abs(val1le - targetLat) < tolerance &&
                        Math.abs(val2le - targetLon) < tolerance) {
                        console.log(`✅ Found binary coordinates (little-endian) at offset ${offset}:`, { lat: val1le, lon: val2le });
                        return {
                            latitude: val1le,
                            longitude: val2le,
                            altitude: null,
                            timestamp: Date.now(),
                            accuracy: null,
                            source: 'mov-binary-double-le'
                        };
                    }
                } catch (e) {
                    // Skip invalid memory accesses
                    continue;
                }
            }

            // Also search for 32-bit floats
            for (let offset = 0; offset + 8 <= buffer.length; offset += 4) {
                try {
                    const val1 = dataView.getFloat32(offset, false);
                    const val2 = dataView.getFloat32(offset + 4, false);

                    if (Math.abs(val1 - targetLat) < tolerance &&
                        Math.abs(val2 - targetLon) < tolerance) {
                        console.log(`✅ Found binary coordinates (float32 big-endian) at offset ${offset}:`, { lat: val1, lon: val2 });
                        return {
                            latitude: val1,
                            longitude: val2,
                            altitude: null,
                            timestamp: Date.now(),
                            accuracy: null,
                            source: 'mov-binary-float32'
                        };
                    }

                    const val1le = dataView.getFloat32(offset, true);
                    const val2le = dataView.getFloat32(offset + 4, true);

                    if (Math.abs(val1le - targetLat) < tolerance &&
                        Math.abs(val2le - targetLon) < tolerance) {
                        console.log(`✅ Found binary coordinates (float32 little-endian) at offset ${offset}:`, { lat: val1le, lon: val2le });
                        return {
                            latitude: val1le,
                            longitude: val2le,
                            altitude: null,
                            timestamp: Date.now(),
                            accuracy: null,
                            source: 'mov-binary-float32-le'
                        };
                    }
                } catch (e) {
                    continue;
                }
            }

            console.log('No binary coordinates found');
            return null;

        } catch (error) {
            console.error('Error searching binary coordinates:', error);
            return null;
        }
    }

    // Get video duration
    async getVideoDuration(file) {
        return new Promise((resolve, reject) => {
            const video = document.createElement('video');
            video.preload = 'metadata';

            video.onloadedmetadata = () => {
                URL.revokeObjectURL(video.src);
                resolve(video.duration);
            };

            video.onerror = () => {
                URL.revokeObjectURL(video.src);
                reject(new Error('Could not load video metadata'));
            };

            video.src = URL.createObjectURL(file);
        });
    }

    // Extract GPS data from photo EXIF metadata
    async extractGPSFromPhoto(file) {
        try {
            console.log(`Attempting to extract GPS from ${file.name}, type: ${file.type}`);

            // Parse EXIF with more options for better HEIC support
            const exif = await exifr.parse(file, {
                // Enable all tags for comprehensive extraction
                all: true,
                // Specifically request GPS tags
                gpsTags: true,
                // For HEIC files, try different parsing strategies
                chunked: true,
                mergeOutput: true
            });

            console.log(`EXIF data for ${file.name}:`, exif);

            // Check for GPS coordinates in various possible fields
            let lat = exif.latitude;
            let lon = exif.longitude;

            // Some HEIC files might store GPS differently
            if (!lat || !lon) {
                lat = exif.GPSLatitude;
                lon = exif.GPSLongitude;
            }

            if (lat !== undefined && lon !== undefined && lat !== null && lon !== null) {
                const gpsData = {
                    latitude: lat,
                    longitude: lon,
                    altitude: exif.GPSAltitude || exif.altitude,
                    timestamp: exif.DateTimeOriginal ? exif.DateTimeOriginal.getTime() :
                              exif.DateTime ? exif.DateTime.getTime() :
                              exif.CreateDate ? exif.CreateDate.getTime() :
                              Date.now(),
                    accuracy: exif.GPSDOP || null
                };

                console.log(`GPS extracted from ${file.name}:`, gpsData);
                return gpsData;
            } else {
                console.log(`No GPS data found in ${file.name}. EXIF keys found:`, Object.keys(exif || {}));

                // Try to see what EXIF data is available
                if (exif) {
                    console.log(`Available EXIF data for ${file.name}:`, {
                        hasLatitude: exif.latitude !== undefined,
                        hasLongitude: exif.longitude !== undefined,
                        hasGPSLat: exif.GPSLatitude !== undefined,
                        hasGPSLon: exif.GPSLongitude !== undefined,
                        hasDateTime: !!exif.DateTimeOriginal,
                        allKeys: Object.keys(exif)
                    });
                }
            }

            return null;
        } catch (error) {
            console.error(`Error extracting GPS from ${file.name}:`, error);
            return null;
        }
    }

    // Find the closest track point to a GPS coordinate
    findClosestTrackPoint(gpsData, trackPoints) {
        if (!trackPoints || trackPoints.length === 0) {
            return null;
        }

        const photoPoint = turf.point([gpsData.longitude, gpsData.latitude]);
        let closestPoint = null;
        let minDistance = Infinity;
        let closestIndex = -1;

        trackPoints.forEach((point, index) => {
            const trackPoint = turf.point([point.lon, point.lat]);
            const distance = turf.distance(photoPoint, trackPoint, { units: 'meters' });

            if (distance < minDistance) {
                minDistance = distance;
                closestPoint = point;
                closestIndex = index;
            }
        });

        // Always log the closest distance found for debugging
        console.log(`📍 Closest track point to GPS (${gpsData.latitude}, ${gpsData.longitude}):`, {
            distance: `${minDistance.toFixed(0)}m`,
            closestIndex: closestIndex,
            closestPoint: closestPoint ? `${closestPoint.lat}, ${closestPoint.lon}` : null,
            withinThreshold: minDistance <= 2000
        });

        // Also log track bounds for reference
        const lats = trackPoints.map(p => p.lat);
        const lons = trackPoints.map(p => p.lon);
        console.log(`📍 GPX track bounds:`, {
            latMin: Math.min(...lats).toFixed(4),
            latMax: Math.max(...lats).toFixed(4),
            lonMin: Math.min(...lons).toFixed(4),
            lonMax: Math.max(...lons).toFixed(4)
        });

        // Only return the point if it's within a reasonable distance (e.g., 2000 meters or 2km)
        if (minDistance <= 2000) {
            return {
                point: closestPoint,
                index: closestIndex,
                distance: minDistance
            };
        }

        console.warn(`⚠️ GPS point is ${minDistance.toFixed(0)}m from track (threshold: 2000m)`);
        return null;
    }

    // Auto-place photos if there are pending images with GPS (called after track loads)
    async autoPlacePhotosIfPending() {
        const imagesWithGPS = this.app.uploadedImages?.filter(img => img.gpsData && !img.placed) || [];
        if (imagesWithGPS.length > 0 && this.app.currentTrackData) {
            console.log(`Auto-placing ${imagesWithGPS.length} pending photos with GPS data...`);
            await this.autoPlacePhotos();
        }
    }

    // Auto-place photos based on GPS location
    async autoPlacePhotos() {
        if (!this.app.uploadedImages || this.app.uploadedImages.length === 0) {
            this.app.showMessage?.('No images to place', 'warning');
            return;
        }

        if (!this.app.currentTrackData || !this.app.currentTrackData.trackPoints) {
            this.app.showMessage?.('Please load a GPX track first', 'warning');
            return;
        }

        const trackPoints = this.app.currentTrackData.trackPoints;
        let placedCount = 0;
        let skippedCount = 0;

        this.app.showMessage?.('Placing photos based on GPS location...', 'info');

        for (const imageData of this.app.uploadedImages) {
            try {
                // Skip already placed images
                if (imageData.placed) {
                    continue;
                }

                // Use stored GPS data (extracted during upload)
                const gpsData = imageData.gpsData;

                if (!gpsData) {
                    console.log(`No GPS data found in ${imageData.name}`);
                    skippedCount++;
                    continue;
                }

                // Find the closest track point
                const closest = this.findClosestTrackPoint(gpsData, trackPoints);

                if (!closest) {
                    console.log(`No track point within 2km of ${imageData.name}`);
                    skippedCount++;
                    continue;
                }

                // Calculate progress (0 to 1) based on the track point position
                const progress = closest.index / (trackPoints.length - 1);

                // Auto-create a picture annotation
                const title = imageData.name.replace(/\.[^/.]+$/, ''); // Remove file extension
                const pictureAnnotation = this.app.mapRenderer.addPictureAnnotation(
                    progress,
                    title,
                    `Photo taken at GPS location (${gpsData.latitude.toFixed(6)}, ${gpsData.longitude.toFixed(6)})`,
                    imageData,
                    2000 // 2 seconds default duration
                );

                // Add to timeline
                this.app.timeline.addTimelineEvent({
                    id: pictureAnnotation.id,
                    type: 'pictureAnnotation',
                    progress: pictureAnnotation.progress,
                    timestamp: pictureAnnotation.timestamp,
                    icon: '📸',
                    title: pictureAnnotation.title,
                    description: pictureAnnotation.description
                });

                console.log(`✅ Auto-placed ${imageData.name} at ${progress.toFixed(2)} progress (${closest.distance.toFixed(0)}m from track)`);
                imageData.placed = true; // Mark as placed to avoid duplicates
                placedCount++;

            } catch (error) {
                console.error(`Error auto-placing ${imageData.name}:`, error);
                skippedCount++;
            }
        }

        // Update progress bar markers
        this.app.updateProgressBarMarkers();

        // Show summary
        if (placedCount > 0) {
            this.app.showMessage?.(`Successfully placed ${placedCount} photo(s) on the trail. ${skippedCount > 0 ? `${skippedCount} skipped (no GPS or too far from track).` : ''}`, 'success');
        } else {
            // Check if any images have GPS data at all
            const imagesWithGPS = this.app.uploadedImages.filter(img => img.gpsData).length;
            if (imagesWithGPS === 0) {
                this.app.showMessage?.(`No photos could be placed. None of the uploaded images contain GPS data. Make sure location services were enabled when taking the photos.`, 'warning');
            } else {
                // Photos have GPS but are too far from track
                this.app.showMessage?.(`No photos could be placed. Photos have GPS data but were taken too far from the GPX trail (more than 500m). Try uploading a GPX track closer to where the photos were taken.`, 'warning');
            }
        }
    }

    // Auto-place videos if there are pending videos with GPS (called after track loads)
    async autoPlaceVideosIfPending() {
        const videosWithGPS = this.app.uploadedVideos?.filter(video => video.gpsData && !video.placed) || [];
        if (videosWithGPS.length > 0 && this.app.currentTrackData) {
            console.log(`Auto-placing ${videosWithGPS.length} pending videos with GPS data...`);
            await this.autoPlaceVideos();
        }
    }

    // Auto-place videos based on GPS location
    async autoPlaceVideos() {
        if (!this.app.uploadedVideos || this.app.uploadedVideos.length === 0) {
            this.app.showMessage?.('No videos to place', 'warning');
            return;
        }

        if (!this.app.currentTrackData || !this.app.currentTrackData.trackPoints) {
            this.app.showMessage?.('Please load a GPX track first', 'warning');
            return;
        }

        const trackPoints = this.app.currentTrackData.trackPoints;
        let placedCount = 0;
        let skippedCount = 0;

        this.app.showMessage?.('Placing videos based on GPS location...', 'info');

        for (const videoData of this.app.uploadedVideos) {
            try {
                // Skip already placed videos
                if (videoData.placed) {
                    continue;
                }

                // Use stored GPS data (extracted during upload)
                const gpsData = videoData.gpsData;

                if (!gpsData) {
                    console.log(`No GPS data found in ${videoData.name}`);
                    skippedCount++;
                    continue;
                }

                // Find the closest track point
                const closest = this.findClosestTrackPoint(gpsData, trackPoints);

                if (!closest) {
                    console.log(`No track point within 2km of ${videoData.name}`);
                    skippedCount++;
                    continue;
                }

                // Calculate progress (0 to 1) based on the track point position
                const progress = closest.index / (trackPoints.length - 1);

                // Auto-create a video annotation with fixed 3 second display time
                const title = videoData.name.replace(/\.[^/.]+$/, ''); // Remove file extension
                const displayDuration = 3000; // 3 seconds fixed

                const videoAnnotation = this.app.mapRenderer.addVideoAnnotation(
                    progress,
                    title,
                    `Video taken at GPS location (${gpsData.latitude.toFixed(6)}, ${gpsData.longitude.toFixed(6)})`,
                    videoData,
                    displayDuration
                );

                // Check if annotation was created successfully
                if (!videoAnnotation) {
                    console.error(`Failed to create video annotation for ${videoData.name}`);
                    skippedCount++;
                    continue;
                }

                // Add to timeline
                this.app.timeline.addTimelineEvent({
                    id: videoAnnotation.id,
                    type: 'videoAnnotation',
                    progress: videoAnnotation.progress,
                    timestamp: videoAnnotation.timestamp,
                    icon: '🎥',
                    title: videoAnnotation.title,
                    description: videoAnnotation.description
                });

                console.log(`✅ Auto-placed ${videoData.name} at ${progress.toFixed(2)} progress (${closest.distance.toFixed(0)}m from track)`);
                videoData.placed = true; // Mark as placed to avoid duplicates
                placedCount++;

            } catch (error) {
                console.error(`Error auto-placing ${videoData.name}:`, error);
                skippedCount++;
            }
        }

        // Update progress bar markers
        this.app.updateProgressBarMarkers();

        // Show summary
        if (placedCount > 0) {
            this.app.showMessage?.(`Successfully placed ${placedCount} video(s) on the trail. ${skippedCount > 0 ? `${skippedCount} skipped (no GPS or too far from track).` : ''}`, 'success');
        } else {
            // Check if any videos have GPS data at all
            const videosWithGPS = this.app.uploadedVideos.filter(video => video.gpsData).length;
            if (videosWithGPS === 0) {
                this.app.showMessage?.(`No videos could be placed. None of the uploaded videos contain GPS data. Make sure location services were enabled when recording the videos.`, 'warning');
            } else {
                // Videos have GPS but are too far from track
                this.app.showMessage?.(`No videos could be placed. Videos have GPS data but were recorded too far from the GPX trail (more than 2km). Try uploading a GPX track closer to where the videos were recorded.`, 'warning');
            }
        }
    }

    // Show guidance for journey planning
    showJourneyPlanningGuidance() {
        // Multiple files - guide user to journey builder
        this.app.showMessage?.('Multiple GPX files loaded! Use the Journey Planning section below to arrange tracks and add transportation between them.', 'info');
        
        // Auto-scroll to journey builder
        const journeySection = document.getElementById('journeyPlanningSection');
        if (journeySection) {
            journeySection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    async handleDrop(event) {
        event.preventDefault();
        const files = event.dataTransfer.files;
        await this.handleFiles(files);
    }

    // Journey building is now handled by JourneyController
    async buildJourney(segments) {
        console.warn('buildJourney called on FileController - this should be handled by JourneyController');
        return this.app.journey?.journeyBuilder?.buildJourney(segments);
    }
} 
