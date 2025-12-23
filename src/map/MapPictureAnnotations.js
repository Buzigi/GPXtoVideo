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
        this.mediaQueue = []; // Queue for sequential media playback
        this.isProcessingQueue = false;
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
     */
    checkAnnotations(progress) {
        // Skip if we're already showing an annotation
        if (this.activePictureAnnotation || this.activeVideoAnnotation || this.isProcessingQueue) return;

        // Combine both picture and video annotations
        const allAnnotations = [...this.pictureAnnotations, ...this.videoAnnotations];

        // Sort by progress to ensure proper order
        allAnnotations.sort((a, b) => a.progress - b.progress);

        for (const annotation of allAnnotations) {
            // Use a more precise triggering system to avoid loops
            const annotationProgress = annotation.progress;
            const threshold = 0.001; // Small threshold for precise triggering

            // Check if we've reached this annotation and haven't shown it yet
            if (progress >= annotationProgress && progress <= annotationProgress + threshold) {
                // Only trigger if we haven't triggered this annotation recently
                if (!annotation.triggered && !annotation.lastShown) {
                    annotation.triggered = true;
                    annotation.lastShown = Date.now(); // Track when it was last shown

                    // Add to media queue for sequential playback
                    this.addToMediaQueue(annotation);
                    this.processMediaQueue();
                    break;
                }
            }
            // Reset triggered flag if we're well before the annotation (for rewinding)
            else if (progress < annotationProgress - (threshold * 2)) {
                annotation.triggered = false;
                // Only reset lastShown if it was shown more than 1 second ago
                if (annotation.lastShown && (Date.now() - annotation.lastShown > 1000)) {
                    annotation.lastShown = null;
                }
            }
        }
    }

    /**
     * Add annotation to media queue for sequential playback
     */
    addToMediaQueue(annotation) {
        this.mediaQueue.push(annotation);
        console.log(`Added ${annotation.type} annotation to media queue:`, annotation.title);
    }

    /**
     * Process the media queue for sequential playback
     */
    async processMediaQueue() {
        if (this.isProcessingQueue || this.mediaQueue.length === 0) {
            return;
        }

        this.isProcessingQueue = true;
        console.log('Processing media queue with', this.mediaQueue.length, 'items');

        // Pause animation while processing media
        if (this.mapRenderer.isAnimating) {
            this.wasAnimating = true;
            this.mapRenderer.isAnimating = false;
        } else {
            this.wasAnimating = false;
        }

        // Process each media item in sequence
        while (this.mediaQueue.length > 0) {
            const annotation = this.mediaQueue.shift();

            try {
                if (annotation.type === 'picture') {
                    await this.showPictureAnnotation(annotation);
                } else if (annotation.type === 'video') {
                    await this.showVideoAnnotation(annotation);
                }
            } catch (error) {
                console.error('Error showing media annotation:', error);
            }
        }

        // Resume animation if it was playing before
        if (this.wasAnimating && this.mapRenderer.app.state.isPlaying) {
            this.resumeAnimation();
        }

        this.isProcessingQueue = false;
        console.log('Media queue processing completed');
    }

    /**
     * Show picture annotation with pause functionality
     */
    async showPictureAnnotation(annotation) {
        return new Promise((resolve) => {
            if (this.activePictureAnnotation) {
                resolve();
                return;
            }

            console.log('Showing picture annotation:', annotation);
            this.activePictureAnnotation = annotation;

            // Create and show picture overlay
            this.createPictureOverlay(annotation);

            // Auto-hide after specified duration
            this.pauseTimeout = setTimeout(() => {
                this.hidePictureAnnotation();
                resolve();
            }, annotation.displayDuration);
        });
    }

    /**
     * Show video annotation with pause functionality
     */
    async showVideoAnnotation(annotation) {
        return new Promise((resolve) => {
            if (this.activeVideoAnnotation) {
                resolve();
                return;
            }

            console.log('Showing video annotation:', annotation);
            this.activeVideoAnnotation = annotation;

            // Create and show video overlay
            this.createVideoOverlay(annotation);

            // Auto-hide after specified duration or when video ends
            const videoElement = document.querySelector('.video-annotation-video');
            if (videoElement) {
                videoElement.addEventListener('ended', () => {
                    console.log('Video playback ended');
                    this.hideVideoAnnotation();
                    resolve();
                }, { once: true });

                // Fallback timeout in case video doesn't play properly
                this.pauseTimeout = setTimeout(() => {
                    console.log('Video display timeout reached');
                    this.hideVideoAnnotation();
                    resolve();
                }, annotation.displayDuration);
            } else {
                // Fallback if video element creation failed
                this.pauseTimeout = setTimeout(() => {
                    this.hideVideoAnnotation();
                    resolve();
                }, annotation.displayDuration);
            }
        });
    }

    /**
     * Create picture overlay UI
     */
    createPictureOverlay(annotation) {
        // Remove existing overlay
        this.removePictureOverlay();

        // Get the map container for positioning the overlay inside it
        const mapContainer = this.mapRenderer.map.getContainer();
        if (!mapContainer) {
            console.error('Map container not found, cannot display picture annotation');
            return;
        }

        // Ensure map container has relative positioning for proper overlay containment
        const containerStyle = window.getComputedStyle(mapContainer);
        if (containerStyle.position === 'static') {
            mapContainer.style.position = 'relative';
        }

        // Create overlay container
        this.pauseOverlay = document.createElement('div');
        this.pauseOverlay.className = 'picture-annotation-overlay map-overlay';
        this.pauseOverlay.innerHTML = `
            <div class="picture-annotation-content">
                <div class="picture-annotation-body">
                    <img src="${annotation.imageData.url}" alt="${annotation.title || 'Annotation image'}" class="picture-annotation-image">
                    ${annotation.title ? `<div class="picture-annotation-title">${annotation.title}</div>` : ''}
                    ${annotation.description ? `<div class="picture-annotation-description">${annotation.description}</div>` : ''}
                    <div class="picture-annotation-progress">
                        <div class="picture-annotation-progress-bar">
                            <div class="picture-annotation-progress-fill"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // No manual close buttons - auto-hide only

        // Add to map container instead of document body for video export capture
        mapContainer.appendChild(this.pauseOverlay);
        
        // Debug: log container and overlay dimensions
        const containerRect = mapContainer.getBoundingClientRect();
        console.log('📸 Picture annotation overlay created:', {
            width: containerRect.width,
            height: containerRect.height,
            position: window.getComputedStyle(mapContainer).position
        });

        // Start progress bar animation
        this.animateProgressBar(annotation.displayDuration);

        // Add fade-in effect
        setTimeout(() => {
            this.pauseOverlay.classList.add('show');
        }, 10);
    }

    /**
     * Animate the progress bar
     */
    animateProgressBar(duration) {
        const progressFill = this.pauseOverlay?.querySelector('.picture-annotation-progress-fill');
        if (progressFill) {
            progressFill.style.transition = `width ${duration}ms linear`;
            progressFill.style.width = '100%';
        }
    }

    /**
     * Create video overlay UI
     */
    createVideoOverlay(annotation) {
        // Remove existing overlay
        this.removePictureOverlay();

        // Get the map container for positioning the overlay inside it
        const mapContainer = this.mapRenderer.map.getContainer();
        if (!mapContainer) {
            console.error('Map container not found, cannot display video annotation');
            return;
        }

        // Ensure map container has relative positioning for proper overlay containment
        const containerStyle = window.getComputedStyle(mapContainer);
        if (containerStyle.position === 'static') {
            mapContainer.style.position = 'relative';
        }

        // Create overlay container
        this.pauseOverlay = document.createElement('div');
        this.pauseOverlay.className = 'video-annotation-overlay map-overlay';
        this.pauseOverlay.innerHTML = `
            <div class="video-annotation-content">
                <div class="video-annotation-body">
                    <video
                        class="video-annotation-video"
                        src="${annotation.videoData.url}"
                        autoplay
                        muted
                        controls
                        playsinline>
                        Your browser does not support the video tag.
                    </video>
                    ${annotation.title ? `<div class="video-annotation-title">${annotation.title}</div>` : ''}
                    ${annotation.description ? `<div class="video-annotation-description">${annotation.description}</div>` : ''}
                    <div class="video-annotation-progress">
                        <div class="video-annotation-progress-bar">
                            <div class="video-annotation-progress-fill"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Add to map container instead of document body for video export capture
        mapContainer.appendChild(this.pauseOverlay);

        // Debug: log container and overlay dimensions
        const containerRect = mapContainer.getBoundingClientRect();
        console.log('🎥 Video annotation overlay created:', {
            width: containerRect.width,
            height: containerRect.height,
            position: window.getComputedStyle(mapContainer).position
        });

        // Start progress bar animation (only used as fallback)
        this.animateVideoProgressBar(annotation.displayDuration);

        // Add fade-in effect
        setTimeout(() => {
            this.pauseOverlay.classList.add('show');
        }, 10);

        // Try to play the video
        const videoElement = this.pauseOverlay.querySelector('.video-annotation-video');
        if (videoElement) {
            videoElement.play().catch(error => {
                console.warn('Auto-play was prevented:', error);
            });
        }
    }

    /**
     * Animate the video progress bar (fallback)
     */
    animateVideoProgressBar(duration) {
        const progressFill = this.pauseOverlay?.querySelector('.video-annotation-progress-fill');
        if (progressFill) {
            progressFill.style.transition = `width ${duration}ms linear`;
            progressFill.style.width = '100%';
        }
    }

    /**
     * Hide video annotation
     */
    hideVideoAnnotation() {
        if (!this.activeVideoAnnotation) return;

        console.log('🎥 Hiding video annotation');

        // Mark the current annotation as finished showing
        if (this.activeVideoAnnotation) {
            this.activeVideoAnnotation.isShowing = false;
        }

        // Clear timeout
        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }

        // Pause and remove video element
        const videoElement = this.pauseOverlay?.querySelector('.video-annotation-video');
        if (videoElement) {
            videoElement.pause();
            videoElement.src = '';
        }

        // Remove overlay with fade-out effect
        if (this.pauseOverlay) {
            this.pauseOverlay.classList.add('hiding');
            setTimeout(() => {
                this.removePictureOverlay();
            }, 300);
        }

        // Reset state
        this.activeVideoAnnotation = null;
    }

    /**
     * Resume animation after media playback
     */
    resumeAnimation() {
        if (!this.wasAnimating) return;

        console.log('▶️ Resuming animation after media display');

        // Use the playback controller to properly resume animation
        this.mapRenderer.app.state.isPlaying = true;
        this.mapRenderer.app.isPlaying = true; // Legacy compatibility

        // Update play button UI
        const playBtn = document.getElementById('playBtn');
        if (playBtn) {
            playBtn.innerHTML = '<i class="fa fa-pause"></i> Pause';
        }

        // Center the map first before resuming animation
        const currentPoint = this.mapRenderer.gpxParser.getInterpolatedPoint(this.mapRenderer.animationProgress);
        if (currentPoint && this.mapRenderer.map) {
            console.log('Centering map on current position:', currentPoint.lat, currentPoint.lon);

            // Stop any ongoing camera movement
            this.mapRenderer.map.stop();

            // Force centering with immediate jump
            this.mapRenderer.map.jumpTo({
                center: [currentPoint.lon, currentPoint.lat],
                zoom: this.mapRenderer.map.getZoom(),
                bearing: 0, // Reset bearing to north
                pitch: 0,   // Reset pitch for top-down view
            });
        }

        // Wait a moment before resuming animation to ensure centering is complete
        setTimeout(() => {
            // Resume animation - set isAnimating to true and restart the loop
            this.mapRenderer.isAnimating = true;
            this.mapRenderer.lastAnimationTime = performance.now();

            // Call the animation controller's animate method to restart the loop
            if (this.mapRenderer.animationController) {
                console.log('Calling animationController.animate() to resume');
                this.mapRenderer.animationController.animate();
            }
        }, 100);
    }

    /**
     * Hide picture annotation and resume animation
     */
    hidePictureAnnotation() {
        if (!this.activePictureAnnotation) return;

        console.log('📸 Hiding picture annotation - animation continues running');
        
        // Mark the current annotation as finished showing
        if (this.activePictureAnnotation) {
            this.activePictureAnnotation.isShowing = false;
        }

        // Clear timeout
        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }

        // Remove overlay with fade-out effect
        if (this.pauseOverlay) {
            this.pauseOverlay.classList.add('hiding');
            setTimeout(() => {
                this.removePictureOverlay();
            }, 300);
        }

        // Reset state
        this.activePictureAnnotation = null;
    }

    /**
     * Remove picture overlay from DOM
     */
    removePictureOverlay() {
        if (this.pauseOverlay) {
            this.pauseOverlay.remove();
            this.pauseOverlay = null;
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
     * Get all annotations (both picture and video)
     */
    getAllAnnotations() {
        return [...this.pictureAnnotations, ...this.videoAnnotations];
    }

    /**
     * Calculate total display time for all media annotations (for video export duration)
     */
    getTotalPictureDisplayTime() {
        let totalTime = 0;

        // Add picture display times
        if (this.pictureAnnotations && this.pictureAnnotations.length > 0) {
            this.pictureAnnotations.forEach(annotation => {
                totalTime += annotation.displayDuration || 3000; // Default 3 seconds
            });
        }

        // Add video display times (capped at 15 seconds per video)
        if (this.videoAnnotations && this.videoAnnotations.length > 0) {
            this.videoAnnotations.forEach(annotation => {
                const displayTime = Math.min(annotation.displayDuration || 5000, 15000); // Cap at 15 seconds
                totalTime += displayTime;
            });
        }

        // Convert from milliseconds to seconds
        return totalTime / 1000;
    }

    /**
     * Remove a picture annotation
     */
    removePictureAnnotation(id) {
        this.pictureAnnotations = this.pictureAnnotations.filter(annotation => annotation.id !== id);
    }

    /**
     * Remove a video annotation
     */
    removeVideoAnnotation(id) {
        this.videoAnnotations = this.videoAnnotations.filter(annotation => annotation.id !== id);
    }

    /**
     * Remove an annotation (either picture or video)
     */
    removeAnnotation(id) {
        this.removePictureAnnotation(id);
        this.removeVideoAnnotation(id);
    }

    /**
     * Clear all media annotations
     */
    clearPictureAnnotations() {
        this.pictureAnnotations = [];
        this.videoAnnotations = [];
        this.mediaQueue = [];
        this.hidePictureAnnotation();
        this.hideVideoAnnotation();
    }

    /**
     * Reset all triggered states (useful when animation restarts)
     */
    resetTriggeredStates() {
        // Reset picture annotations
        this.pictureAnnotations.forEach(annotation => {
            annotation.triggered = false;
            annotation.lastShown = null;
            annotation.isShowing = false;
        });

        // Reset video annotations
        this.videoAnnotations.forEach(annotation => {
            annotation.triggered = false;
            annotation.lastShown = null;
            annotation.isShowing = false;
        });

        // Clear media queue
        this.mediaQueue = [];
        this.isProcessingQueue = false;
    }

    /**
     * Clean up resources
     */
    cleanup() {
        this.clearPictureAnnotations();
        this.removePictureOverlay();
        
        if (this.pauseTimeout) {
            clearTimeout(this.pauseTimeout);
            this.pauseTimeout = null;
        }
    }
} 