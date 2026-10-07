"""
Targeted QA Data Cleanup Script
================================
Safely deletes synthetic QA entities created by seed_full_qa_data.py.
Preserves existing platform Super Administrator (admin@1234.com) and real data.
"""

import os
import sys

# Add backend directory to sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from scripts.seed_full_qa_data import cleanup_qa_data

if __name__ == "__main__":
    cleanup_qa_data()
