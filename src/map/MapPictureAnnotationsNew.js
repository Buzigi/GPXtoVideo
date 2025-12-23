/**
 * MapPictureAnnotations - Handles picture and video annotation functionality for the map
 */
export class MapPictureAnnotations {
    constructor(mapRenderer) {
        this.mapRenderer = mapRenderer;
        this.pictureAnnotations = [];
        this.videoAnnotations = [];
        this.activePictureAnnotation = null;
        this.activeVideoAnnotation = null;
        this.pauseOverlay = null;
        this.pauseTimeout = null;
        this.queuedPhotos = []; // Queue for multiple photos at same location
        this.isProcessingQueue = false; // Flag for sequential media playback
        this.currentVideoElement = null; // Store reference to current video element
    }

    /**
     * Add a picture annotation
     */
    addPictureAnnotation(progress, title, description, imageData, displayDuration = 3000) {
        const annotation = {
            id: Date.now() + Math.random(),
            progress,
            title,
            description,
            imageData,
            displayDuration,
            timestamp: new Date(),
            type: 'picture'
        };

        this.pictureAnnotations.push(annotation);
        console.log('Picture annotation added:', annotation);
        return annotation;
    }

    /**
     * Add a video annotation
     */
    addVideoAnnotation(progress, title, description, videoData, displayDuration = 5000) {
        const annotation = {
            id: Date.now() + Math.random(),
            progress,
            title,
            description,
            videoData,
            displayDuration,
            timestamp: new Date(),
            type: 'video'
        };

        this.videoAnnotations.push(annotation);
        console.log('Video annotation added:', annotation);
        return annotation;
    }

    /**
     * Check for picture and video annotations during animation
     * Groups media at same location and plays them sequentially
     */
    checkAnnotations(progress) {
        // Skip if we're already processing a media queue
        if (this.isProcessingQueue) {
            return;
        }

        const threshold = 0.005; // Increased threshold for better grouping

        // Build combined annotations array with deep cloning to preserve nested data
        const allAnnotations = [];
        for (const a of this.pictureAnnotations) {
            const cloned = JSON.parse(JSON.stringify(a));
            cloned.mediaType = 'picture';
            allAnnotations.push(cloned);
        }
        for (const a of this.videoAnnotations) {
            const cloned = JSON.parse(JSON.stringify(a));
            cloned.mediaType = 'video';
            allAnnotations.push(cloned);
        }

        console.log('🔍 checkAnnotations called, progress:', progress, 'total annotations:', allAnnotations.length);

        // Find all annotations that should trigger at this progress
        const triggeredAnnotations = [];
        for (const annotation of allAnnotations) {
            const annotationProgress = annotation.progress;
            const shouldTrigger = progress >= annotationProgress && progress <= annotationProgress + threshold
                && !annotation.triggered && !annotation.lastShown;

            console.log(`  Checking ${annotation.mediaType} "${annotation.title}": progress=${annotationProgress}, shouldTrigger=${shouldTrigger}, triggered=${annotation.triggered}, lastShown=${annotation.lastShown}`);

            if (shouldTrigger) {
                triggeredAnnotations.push(annotation);
            }
        }

        if (triggeredAnnotations.length > 0) {
            // Sort by progress, then by type (pictures first, then videos)
            triggeredAnnotations.sort((a, b) => {
                if (a.progress !== b.progress) {
                    return a.progress - b.progress;
                }
                return a.mediaType === 'picture' ? -1 : 1;
            });

            console.log('🎯 Triggered annotations to play:', triggeredAnnotations.map(a => ({ type: a.mediaType, title: a.title })));

            // Mark all as triggered
            for (const annotation of triggeredAnnotations) {
                const original = this.findOriginalAnnotation(annotation);
                if (original) {
                    original.triggered = true;
                    original.lastShown = Date.now();
                }
            }

            // Play sequentially
            this.playMediaSequentially(triggeredAnnotations);
        }

        // Reset triggered flags for annotations we've passed
        for (const annotation of allAnnotations) {
            const minProgress = annotation.progress - (threshold * 2);
            if (progress < minProgress) {
                const original = this.findOriginalAnnotation(annotation);
                if (original) {
                    const shouldReset = !original.lastShown || (Date.now() - original.lastShown > 1000);
                    if (shouldReset) {
                        original.triggered = false;
                        original.lastShown = null;
                    }
                }
            }
        }
    }

    /**
     * Find original annotation reference
     */
    findOriginalAnnotation(annotation) {
        if (annotation.mediaType === 'picture') {
            return this.pictureAnnotations.find(a => a.id === annotation.id);
        } else {
            return this.videoAnnotations.find(a => a.id === annotation.id);
        }
    }

    /**
     * Play multiple media items sequentially
     * Each media plays for its exact duration: photos 2s, videos 3s
     */
    async playMediaSequentially(annotations) {
        if (annotations.length === 0) return;

        this.isProcessingQueue = true;
        this.queuedPhotos = [];

        console.log(`📽️ Playing ${annotations.length} media items sequentially`);

        // Slow down animation before starting playback
        if (this.mapRenderer.onMediaStartPlaying) {
            this.mapRenderer.onMediaStartPlaying();
        }

        // Clean up any existing overlay before starting
        this.removeMediaOverlay();

        for (let i = 0; i < annotations.length; i++) {
            const annotation = annotations[i];
            const duration = annotation.mediaType === 'picture' ? 2000 : 5000; // 2s photos, 5s videos
            console.log(`📽️ [${i + 1}/${annotations.length}] ${annotation.mediaType}: "${annotation.title}" for ${duration}ms`);

            // Show media overlay
            this.showMediaOverlay(annotation, annotation.mediaType);

            // Wait for exact display duration
            await new Promise(resolve => setTimeout(resolve, duration));

            // Hide and wait for hide animation to complete
            await this.hideMediaOverlay();
        }

        // All media items done, restore normal animation speed
        if (this.mapRenderer.onMediaStopPlaying) {
            this.mapRenderer.onMediaStopPlaying();
        }

        this.isProcessingQueue = false;
        console.log(`✅ Finished playing ${annotations.length} media items`);
    }

    /**
     * Show media overlay (picture or video) - simple, direct approach
     */
    showMediaOverlay(annotation, mediaType) {
        console.log('🖼️ showMediaOverlay called:', { mediaType, title: annotation.title, hasVideoData: !!annotation.videoData, hasImageData: !!annotation.imageData });

        const mapContainer = this.mapRenderer.map.getContainer();
        if (!mapContainer) {
            console.error('❌ No map container found');
            return;
        }

        // Remove any existing overlay first
        this.removeMediaOverlay();

        const containerRect = mapContainer.getBoundingClientRect();

        if (mediaType === 'picture') {
            // Picture: smaller, on left side at 65% height
            const maxSize = Math.min(containerRect.width, containerRect.height) * 0.48;
            const overlaySize = Math.min(400, maxSize);
            const leftPosition = 20;
            const containerHeight = mapContainer.clientHeight;
            const topPosition = (containerHeight * 0.65) - (overlaySize / 2);

            this.mediaOverlay = document.createElement('div');
            this.mediaOverlay.className = 'picture-annotation-overlay-small';
            this.mediaOverlay.style.cssText = `
                position: absolute;
                left: ${leftPosition}px;
                top: ${topPosition}px;
                width: ${overlaySize}px;
                height: ${overlaySize}px;
                background: rgba(27, 42, 32, 0.85);
                backdrop-filter: blur(8px);
                border-radius: 8px;
                padding: 8px;
                box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
                border: 1px solid rgba(193, 101, 47, 0.4);
                z-index: 1000;
                transition: all 0.3s ease;
                transform: translateX(-10px);
                opacity: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                overflow: hidden;
            `;

            const img = document.createElement('img');
            img.src = annotation.imageData.url;
            img.alt = annotation.title || 'Annotation image';
            img.style.cssText = 'width: 100%; height: 100%; object-fit: cover; border-radius: 4px;';
            this.mediaOverlay.appendChild(img);

        } else {
            console.log('🎥 Creating video overlay...');
            // Video: much larger, vertically centered on left
            // Use up to 70% of screen width, max 800px
            const videoWidth = Math.min(800, containerRect.width * 0.7);
            const containerHeight = mapContainer.clientHeight;
            // Default to landscape (16:9), but will be adjusted by video metadata
            const videoHeight = videoWidth * 0.5625;
            const leftPosition = 20;
            const topPosition = (containerHeight - videoHeight) / 2;

            this.mediaOverlay = document.createElement('div');
            this.mediaOverlay.className = 'video-annotation-overlay-large';
            this.mediaOverlay.style.cssText = `
                position: absolute;
                left: ${leftPosition}px;
                top: ${topPosition}px;
                width: ${videoWidth}px;
                height: ${videoHeight}px;
                background: rgba(0, 0, 0, 0.9);
                border-radius: 12px;
                padding: 0;
                box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
                border: 2px solid rgba(193, 101, 47, 0.6);
                z-index: 1000;
                opacity: 0;
                transform: translateX(-20px);
                transition: opacity 0.3s ease, transform 0.3s ease;
                overflow: hidden;
            `;

            const video = document.createElement('video');
            console.log('🎥 Video element created, src:', annotation.videoData?.url);
            video.src = annotation.videoData.url;
            video.autoplay = true;
            video.muted = true;
            video.playsInline = true;
            video.style.cssText = 'width: 100%; height: 100%; object-fit: contain; display: block;';
            this.currentVideoElement = video;

            // Detect video orientation and adjust container size
            video.addEventListener('loadedmetadata', () => {
                const videoAspectRatio = video.videoWidth / video.videoHeight;
                console.log(`🎥 Video metadata loaded: ${video.videoWidth}x${video.videoHeight}, aspect=${videoAspectRatio.toFixed(2)}`);

                // If portrait (taller than wide), adjust container to fit better
                if (videoAspectRatio < 0.8) {
                    // Portrait video - make it taller
                    const portraitHeight = Math.min(containerHeight * 0.8, videoWidth * (1 / videoAspectRatio));
                    const portraitWidth = portraitHeight * videoAspectRatio;

                    this.mediaOverlay.style.width = `${portraitWidth}px`;
                    this.mediaOverlay.style.height = `${portraitHeight}px`;
                    this.mediaOverlay.style.top = `${(containerHeight - portraitHeight) / 2}px`;
                    console.log(`🎥 Portrait mode: ${portraitWidth.toFixed(0)}x${portraitHeight.toFixed(0)}`);
                }
            });

            video.play().then(() => {
                console.log('✅ Video playing successfully');
            }).catch(err => {
                console.error('❌ Video play error:', err);
            });

            const titleBar = document.createElement('div');
            titleBar.textContent = annotation.title;
            titleBar.style.cssText = `
                position: absolute;
                bottom: 0;
                left: 0;
                right: 0;
                background: linear-gradient(transparent, rgba(0, 0, 0, 0.9));
                color: white;
                padding: 30px 12px 12px 12px;
                font-size: 14px;
                font-weight: 500;
                text-align: center;
                pointer-events: none;
            `;

            this.mediaOverlay.appendChild(video);
            this.mediaOverlay.appendChild(titleBar);
            console.log('🎥 Video overlay created, appending to map container');
        }

        mapContainer.appendChild(this.mediaOverlay);
        console.log('✅ Overlay appended to DOM, size:', this.mediaOverlay.offsetWidth, 'x', this.mediaOverlay.offsetHeight);

        // Animate in
        requestAnimationFrame(() => {
            this.mediaOverlay.style.opacity = '1';
            this.mediaOverlay.style.transform = 'translateX(0)';
            console.log('✅ Animation triggered');
        });
    }

    /**
     * Hide media overlay and wait for animation to complete
     */
    async hideMediaOverlay() {
        if (!this.mediaOverlay) {
            this.currentVideoElement = null;
            return Promise.resolve();
        }

        return new Promise(resolve => {
            // Fade out
            this.mediaOverlay.style.opacity = '0';
            this.mediaOverlay.style.transform = 'translateX(-20px)';

            // Wait for fade out animation, then remove
            setTimeout(() => {
                this.removeMediaOverlay();
                resolve();
            }, 300);
        });
    }

    /**
     * Remove media overlay immediately
     */
    removeMediaOverlay() {
        if (this.mediaOverlay) {
            this.mediaOverlay.remove();
            this.mediaOverlay = null;
        }
        this.currentVideoElement = null;
    }

    /**
     * Show picture annotation as small overlay without stopping animation
     */
    async showPictureAnnotation(annotation, skipAutoHide = false) {
        if (this.activePictureAnnotation) {
            // If already showing, queue the next photo (unless in sequential mode)
            if (!this.isProcessingQueue) {
                this.queuedPhotos = this.queuedPhotos || [];
                this.queuedPhotos.push(annotation);
                console.log('Photo queued:', annotation.title);
            }
            return;
        }

        console.log('Showing picture annotation:', annotation);
        this.activePictureAnnotation = annotation;

        // Notify MapRenderer to slow down animation
        if (this.mapRenderer.onMediaStartPlaying) {
            this.mapRenderer.onMediaStartPlaying();
        }

        // Create and show picture overlay
        this.createSmallPictureOverlay(annotation);

        // Only set auto-hide timeout if not in sequential mode
        // In sequential mode, playMediaSequentially handles the timing
        if (!skipAutoHide) {
            this.pauseTimeout = setTimeout(() => {
                this.hidePictureAnnotation();
            }, annotation.displayDuration);
        }
    }

    /**
     * Create small picture overlay UI in bottom right corner
     */
    createSmallPictureOverlay(annotation) {
        // Remove existing overlay
        this.removePictureOverlay();

        // Get the map container and screen dimensions
        const mapContainer = this.mapRenderer.map.getContainer();
        if (!mapContainer) {
            console.error('Map container not found, cannot display picture annotation');
            return;
        }

        const containerRect = mapContainer.getBoundingClientRect();
        // Calculate max size to be less than 1/2 of screen (2x larger than before)
        const maxSize = Math.min(containerRect.width, containerRect.height) * 0.48; // 48% of smaller dimension
        const overlaySize = Math.min(400, maxSize); // Max 400px, but limited by screen size

        // Position photo at 3/4 screen height on the left
        const containerWidth = mapContainer.clientWidth;
        const containerHeight = mapContainer.clientHeight;
        const leftPosition = 20; // 20px from left edge
        const topPosition = (containerHeight * 0.65) - (overlaySize / 2); // Center at 75% height

        // Create overlay container
        this.pauseOverlay = document.createElement('div');
        this.pauseOverlay.className = 'picture-annotation-overlay-small';
        this.pauseOverlay.style.cssText = `
            position: absolute;
            left: ${leftPosition}px;
            top: ${topPosition}px;
            width: ${overlaySize}px;
            height: ${overlaySize}px;
            background: rgba(27, 42, 32, 0.85);
            backdrop-filter: blur(8px);
            border-radius: 8px;
            padding: 8px;
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
            border: 1px solid rgba(193, 101, 47, 0.4);
            z-index: 1000;
            transition: all 0.3s ease;
            transform: translateX(-10px);
            opacity: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            overflow: hidden;
        `;

        // Create image element using DOM to avoid template string issues with URLs containing //
        const img = document.createElement('img');
        img.src = annotation.imageData.url;
        img.alt = annotation.title || 'Annotation image';
        img.style.cssText = 'width: 100%; height: 100%; object-fit: cover; border-radius: 4px;';
        this.pauseOverlay.appendChild(img);

        // Add to map container
        mapContainer.appendChild(this.pauseOverlay);

        // Animate in
        setTimeout(() => {
            this.pauseOverlay.style.transform = 'translateX(0)';
            this.pauseOverlay.style.opacity = '1';
        }, 10);

        const overlayRect = this.pauseOverlay.getBoundingClientRect();
        console.log('📸 Small picture annotation overlay created:', {
            width: overlayRect.width,
            height: overlayRect.height,
            screenSize: `${overlaySize}px (max 24% of screen)`
        });
    }

    /**
     * Hide picture annotation
     * @param {boolean} restoreSpeed - Whether to restore normal animation speed (default: true)
     */
    hidePictureAnnotation(restoreSpeed = true) {
        if (!this.activePictureAnnotation && !this.pauseOverlay) return;

        console.log('📸 Hiding picture annotation');

        if (this.activePictureAnnotation) {
            this.activePictureAnnotation.isShowing = false;
            this.activePictureAnnotation = null;
        }

        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }

        if (this.pauseOverlay) {
            this.pauseOverlay.classList.add('hiding');
            this.pauseOverlay.style.opacity = '0';
            this.pauseOverlay.style.transform = 'translateX(-10px)';

            setTimeout(() => {
                this.removePictureOverlay();
                // Process queued photos ONLY if not in sequential playback mode
                // (sequential mode handles its own queue processing)
                if (!this.isProcessingQueue && this.queuedPhotos && this.queuedPhotos.length > 0) {
                    const nextPhoto = this.queuedPhotos.shift();
                    setTimeout(() => {
                        this.showPictureAnnotation(nextPhoto);
                    }, 200); // Small delay between photos
                } else if (restoreSpeed) {
                    // No more queued photos and speed restoration requested
                    if (this.mapRenderer.onMediaStopPlaying) {
                        this.mapRenderer.onMediaStopPlaying();
                    }
                }
            }, 300);
        }
    }

    /**
     * Remove picture overlay
     */
    removePictureOverlay() {
        if (this.pauseOverlay) {
            this.pauseOverlay.remove();
            this.pauseOverlay = null;
        }
    }

    /**
     * Show video annotation as overlay
     */
    async showVideoAnnotation(annotation, skipAutoHide = false) {
        if (this.activeVideoAnnotation) {
            console.log('Video already active, skipping:', annotation.title);
            return;
        }

        console.log('Showing video annotation:', annotation);
        this.activeVideoAnnotation = annotation;

        // Notify MapRenderer to slow down animation
        if (this.mapRenderer.onMediaStartPlaying) {
            this.mapRenderer.onMediaStartPlaying();
        }

        // Create and show video overlay
        this.createVideoOverlay(annotation);

        // Only set auto-hide timeout if not in sequential mode
        if (!skipAutoHide) {
            this.pauseTimeout = setTimeout(() => {
                this.hideVideoAnnotation();
            }, annotation.displayDuration);
        }
    }

    /**
     * Create video overlay UI (bigger, positioned on left side)
     */
    createVideoOverlay(annotation) {
        // Remove existing overlay
        this.removePictureOverlay();

        // Get the map container
        const mapContainer = this.mapRenderer.map.getContainer();
        if (!mapContainer) {
            console.error('Map container not found, cannot display video annotation');
            return;
        }

        const containerRect = mapContainer.getBoundingClientRect();
        // Make video larger - 60% of screen width
        const videoWidth = Math.min(600, containerRect.width * 0.5);
        const videoHeight = videoWidth * 0.5625; // 16:9 aspect ratio

        // Position video on the left side, vertically centered
        const leftPosition = 20;
        const containerHeight = mapContainer.clientHeight;
        const containerWidth = mapContainer.clientWidth;
        const topPosition = (containerHeight - videoHeight) / 2;

        // Create overlay container
        this.pauseOverlay = document.createElement('div');
        this.pauseOverlay.className = 'video-annotation-overlay-large';
        this.pauseOverlay.style.cssText = `
            position: absolute;
            left: ${leftPosition}px;
            top: ${topPosition}px;
            width: ${videoWidth}px;
            height: ${videoHeight}px;
            background: rgba(0, 0, 0, 0.9);
            border-radius: 12px;
            padding: 0;
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
            border: 2px solid rgba(193, 101, 47, 0.6);
            z-index: 1000;
            opacity: 0;
            transform: translateX(-20px);
            transition: opacity 0.3s ease, transform 0.3s ease;
            overflow: hidden;
        `;

        // Trigger animation
        requestAnimationFrame(() => {
            this.pauseOverlay.style.opacity = '1';
            this.pauseOverlay.style.transform = 'translateX(0)';
        });

        // Create video element
        const video = document.createElement('video');
        video.src = annotation.videoData.url;
        video.autoplay = true;
        video.muted = true; // Muted for autoplay to work in browsers
        video.playsInline = true;
        video.style.cssText = `
            width: 100%;
            height: 100%;
            object-fit: contain;
            display: block;
        `;

        // Store reference to video element so we can wait for it to play
        this.currentVideoElement = video;

        // Manually trigger play() to ensure it starts
        video.play().catch(err => {
            console.error('Video play error:', err);
        });

        // Create title bar overlay
        const titleBar = document.createElement('div');
        titleBar.textContent = annotation.title;
        titleBar.style.cssText = `
            position: absolute;
            bottom: 0;
            left: 0;
            right: 0;
            background: linear-gradient(transparent, rgba(0, 0, 0, 0.9));
            color: white;
            padding: 30px 12px 12px 12px;
            font-size: 14px;
            font-weight: 500;
            text-align: center;
            pointer-events: none;
        `;

        // Assemble video overlay
        this.pauseOverlay.appendChild(video);
        this.pauseOverlay.appendChild(titleBar);
        mapContainer.appendChild(this.pauseOverlay);
    }

    /**
     * Hide video annotation
     * @param {boolean} restoreSpeed - Whether to restore normal animation speed (default: true)
     */
    hideVideoAnnotation(restoreSpeed = true) {
        if (!this.activeVideoAnnotation && !this.pauseOverlay) return;

        console.log('🎥 Hiding video annotation');

        // Clear video element reference
        this.currentVideoElement = null;

        if (this.activeVideoAnnotation) {
            this.activeVideoAnnotation.isShowing = false;
            this.activeVideoAnnotation = null;
        }

        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }

        if (this.pauseOverlay) {
            this.pauseOverlay.classList.add('hiding');
            this.pauseOverlay.style.opacity = '0';

            setTimeout(() => {
                this.removePictureOverlay();
                // Restore speed if requested
                if (restoreSpeed && this.mapRenderer.onMediaStopPlaying) {
                    this.mapRenderer.onMediaStopPlaying();
                }
            }, 300);
        }
    }

    /**
     * Get all picture annotations
     */
    getPictureAnnotations() {
        return this.pictureAnnotations;
    }

    /**
     * Get all video annotations
     */
    getVideoAnnotations() {
        return this.videoAnnotations;
    }

    /**
     * Get total display time for all picture annotations (in seconds)
     */
    getTotalPictureDisplayTime() {
        if (!this.pictureAnnotations || this.pictureAnnotations.length === 0) {
            return 0;
        }

        let totalTime = 0;
        this.pictureAnnotations.forEach(annotation => {
            totalTime += annotation.displayDuration || 3000; // Default 3 seconds
        });

        return totalTime / 1000; // Convert to seconds
    }

    /**
     * Remove a picture annotation by ID
     */
    removePictureAnnotation(id) {
        this.pictureAnnotations = this.pictureAnnotations.filter(annotation => annotation.id !== id);
    }

    /**
     * Clear all picture annotations
     */
    clearPictureAnnotations() {
        this.pictureAnnotations = [];
        this.videoAnnotations = [];
        this.hidePictureAnnotation();
        this.hideVideoAnnotation();
    }

    /**
     * Reset triggered states for all annotations
     */
    resetTriggeredStates() {
        this.pictureAnnotations.forEach(annotation => {
            annotation.triggered = false;
            annotation.lastShown = null;
            annotation.isShowing = false;
        });
        this.videoAnnotations.forEach(annotation => {
            annotation.triggered = false;
            annotation.lastShown = null;
            annotation.isShowing = false;
        });
    }

    /**
     * Cleanup method
     */
    cleanup() {
        this.clearPictureAnnotations();
        this.removePictureOverlay();
        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }
        this.queuedPhotos = [];
        this.currentVideoElement = null;
    }
}