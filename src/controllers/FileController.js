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
        
        // Handle GPX files first
        if (gpxFiles.length > 0) {
            await this.handleGPXFiles(gpxFiles);
        }
        
        // Handle image files for annotations
        if (imageFiles.length > 0) {
            await this.handleImageFiles(imageFiles);
        }
        
        // If no valid files
        if (gpxFiles.length === 0 && imageFiles.length === 0) {
            console.error('Please select GPX or image files');
            this.app.showMessage?.('Please select valid GPX or image files', 'error');
            return;
        }
    }

    async handleGPXFiles(gpxFiles) {
        // Track file upload
        AnalyticsTracker.trackFileUpload(gpxFiles.length, gpxFiles.length === 1 ? 'single' : 'multiple');

        // Track activity for feedback solicitation
        FeedbackSolicitation.trackActivity('file_upload');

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
        FeedbackSolicitation.trackActivity('image_upload');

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

                // Show message about images being ready for annotations
                const message = imagesWithGPS > 0
                    ? `${processedCount} images ready (${imagesWithGPS} with GPS data). Click "📸 Auto Place Photos" for automatic placement.`
                    : `${processedCount} images ready for annotation. No GPS data found in images.`;

                this.app.showMessage?.(message, imagesWithGPS > 0 ? 'success' : 'info');

                // Update the annotation modal to show available images
                if (this.app.notes && this.app.notes.updateImageLibrary) {
                    this.app.notes.updateImageLibrary(this.app.uploadedImages);
                }
            }

        } catch (error) {
            console.error('Error processing image files:', error);
            this.app.showMessage?.('Error processing image files: ' + error.message, 'error');
        }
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

        // Only return the point if it's within a reasonable distance (e.g., 2000 meters or 2km)
        if (minDistance <= 2000) {
            return {
                point: closestPoint,
                index: closestIndex,
                distance: minDistance
            };
        }

        return null;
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
