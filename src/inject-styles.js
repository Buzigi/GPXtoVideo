// Inject custom styles for stats positioning
const customStyles = `
<style>
/* Move stats to top left corner as vertical column */
.live-stats-overlay {
    position: absolute !important;
    top: 20px !important;
    left: 20px !important;
    right: auto !important;
    bottom: auto !important;
    background: rgba(27, 42, 32, 0.5) !important;
    backdrop-filter: blur(5px) !important;
    border-radius: 8px !important;
    padding: 8px 12px !important;
    border: 1px solid rgba(193, 101, 47, 0.2) !important;
    z-index: 1000 !important;
    width: auto !important; /* Dynamic width based on content */
    min-width: 120px !important;
}

/* Ensure stats content is in a vertical column */
.live-stats-content {
    display: flex !important;
    flex-direction: column !important;
    gap: 6px !important;
    align-items: flex-start !important;
}

.live-stat-item {
    color: #ffffff !important;
    font-size: 13px !important;
    font-weight: 500 !important;
    display: flex !important;
    align-items: center !important;
    gap: 8px !important;
    line-height: 1.2 !important;
}

/* Show only the abbreviated labels */
.live-stat-label {
    font-weight: 600 !important;
    opacity: 1 !important;
}

/* Hide full labels for more compact display */
.live-stat-full-label {
    display: none !important;
}

.live-stat-value {
    font-family: 'JetBrains Mono', monospace !important;
    font-size: 13px !important;
    font-weight: 400 !important;
}


/* Adjust elevation profile container to not overlap with stats */
.elevation-profile-container {
    bottom: 45px !important;
    left: 20px !important;
    right: 20px !important;
    top: auto !important;
}

/* Small photo overlay in bottom right */
.picture-annotation-overlay-small {
    position: absolute;
    bottom: 20px;
    right: 20px;
    width: 200px;
    max-width: 300px;
    background: rgba(27, 42, 32, 0.95);
    backdrop-filter: blur(10px);
    border-radius: 12px;
    padding: 12px;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
    border: 2px solid rgba(193, 101, 47, 0.5);
    z-index: 1000;
    transition: all 0.3s ease;
    transform: translateY(10px);
    opacity: 0;
}

.picture-annotation-overlay-small.showing {
    transform: translateY(0);
    opacity: 1;
}

.picture-annotation-overlay-small.hiding {
    transform: translateY(10px);
    opacity: 0;
}
</style>
`;

// Inject styles into the document head
document.addEventListener('DOMContentLoaded', () => {
    const styleElement = document.createElement('div');
    styleElement.innerHTML = customStyles;
    document.head.appendChild(styleElement.firstElementChild);
});