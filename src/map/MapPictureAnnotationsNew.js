/**
 * MapPictureAnnotations - Handles picture annotation functionality for the map
 */
export class MapPictureAnnotations {
    constructor(mapRenderer) {
        this.mapRenderer = mapRenderer;
        this.pictureAnnotations = [];
        this.activePictureAnnotation = null;
        this.pauseOverlay = null;
        this.pauseTimeout = null;
        this.queuedPhotos = []; // Queue for multiple photos at same location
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
     * Check for picture annotations during animation
     */
    checkAnnotations(progress) {
        // Allow multiple photos to be shown even if one is active

        for (const annotation of this.pictureAnnotations) {
            // Use a more precise triggering system to avoid loops
            const annotationProgress = annotation.progress;
            const threshold = 0.001; // Small threshold for precise triggering

            // Check if we've reached this annotation and haven't shown it yet
            if (progress >= annotationProgress && progress <= annotationProgress + threshold) {
                // Only trigger if we haven't triggered this annotation recently
                if (!annotation.triggered && !annotation.lastShown) {
                    annotation.triggered = true;
                    annotation.lastShown = Date.now(); // Track when it was last shown
                    this.showPictureAnnotation(annotation);
                    // Don't break - continue to check for other annotations at same progress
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
     * Show picture annotation as small overlay without stopping animation
     */
    async showPictureAnnotation(annotation) {
        if (this.activePictureAnnotation) {
            // If already showing, queue the next photo
            this.queuedPhotos = this.queuedPhotos || [];
            this.queuedPhotos.push(annotation);
            console.log('Photo queued:', annotation.title);
            return;
        }

        console.log('Showing picture annotation:', annotation);
        this.activePictureAnnotation = annotation;

        // Create and show picture overlay
        this.createSmallPictureOverlay(annotation);

        // Auto-hide after specified duration
        this.pauseTimeout = setTimeout(() => {
            this.hidePictureAnnotation();
        }, annotation.displayDuration);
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

        this.pauseOverlay.innerHTML = `
            <img src="${annotation.imageData.url}" alt="${annotation.title || 'Annotation image'}"
                 style="
                     width: 100%;
                     height: 100%;
                     object-fit: cover;
                     border-radius: 4px;
                ">
        `;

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
     */
    hidePictureAnnotation() {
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
                // Process queued photos
                if (this.queuedPhotos && this.queuedPhotos.length > 0) {
                    const nextPhoto = this.queuedPhotos.shift();
                    setTimeout(() => {
                        this.showPictureAnnotation(nextPhoto);
                    }, 200); // Small delay between photos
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
     * Get all picture annotations
     */
    getPictureAnnotations() {
        return this.pictureAnnotations;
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
        this.hidePictureAnnotation();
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
    }
}